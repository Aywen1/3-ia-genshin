import type {
  QuestPhase,
  QuestSnapshot,
  RuntimeAssets,
  WorldRegion
} from "./contracts";
import {
  AUDIO_CUES,
  type AudioBus,
  type AudioCueId
} from "./audioCatalog";

const SETTINGS_KEY = "teyvat.audio.v1";
const MAX_ONE_SHOTS = 32;
const MAX_LOOPS = 12;
const MAX_DECODED_BYTES = 64 * 1024 * 1024;

const QUEST_TRACKS: Partial<Record<QuestPhase, string>> = {
  briefing: "quest-music-city",
  city_pylons: "quest-music-city",
  lake_memories: "quest-music-lake",
  train_escape: "quest-music-train",
  observatory: "quest-music-lake",
  boss: "quest-music-boss",
  finale: "quest-music-finale"
};

export interface AudioSettings {
  master: number;
  music: number;
  sfx: number;
  ambience: number;
  voice: number;
  ui: number;
  muted: boolean;
}

export interface AudioDiagnostics {
  state: "unavailable" | AudioContextState;
  activeVoices: number;
  activeLoops: number;
  decodedBytes: number;
  rejectedEvents: number;
  currentMusic?: string;
  region: WorldRegion;
}

export interface AudioPosition {
  x: number;
  y: number;
  z: number;
}

export interface AudioPlayOptions {
  position?: AudioPosition;
  gain?: number;
  pitch?: number;
  entityId?: string;
}

interface ActiveSource {
  source: AudioBufferSourceNode;
  started: number;
}

interface ActiveLoop {
  source: AudioBufferSourceNode;
  gain: GainNode;
  bank: string;
}

interface DecodedBank {
  buffer: AudioBuffer;
  bytes: number;
  lastUsed: number;
}

export class AudioSystem {
  private readonly context?: AudioContext;
  private readonly master?: GainNode;
  private readonly compressor?: DynamicsCompressorNode;
  private readonly buses = new Map<AudioBus, GainNode>();
  private readonly decoded = new Map<string, DecodedBank>();
  private readonly decoding = new Map<string, Promise<AudioBuffer | undefined>>();
  private readonly activeSources: ActiveSource[] = [];
  private readonly loops = new Map<string, ActiveLoop>();
  private readonly cooldowns = new Map<string, number>();
  private readonly listeners = new Set<(settings: AudioSettings) => void>();
  private readonly mediaSources = new WeakMap<
    HTMLMediaElement,
    MediaElementAudioSourceNode
  >();
  private settings: AudioSettings;
  private decodedBytes = 0;
  private rejectedEvents = 0;
  private randomState = 0x41c64e6d;
  private currentMusic?: string;
  private lastQuestPhase?: QuestPhase;
  private lastDialogueLine?: number;
  private lastQuestProgress = -1;
  private lastWeather?: QuestSnapshot["weather"];
  private lastBossPhase?: number;
  private region: WorldRegion = "meadow";
  private trainState = "inactive";
  private trainPassenger = false;

  public constructor(private readonly assets: RuntimeAssets) {
    this.settings = loadSettings();
    const Context = window.AudioContext ??
      (window as typeof window & { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Context) return;
    this.context = new Context({ latencyHint: "interactive" });
    this.master = this.context.createGain();
    this.compressor = this.context.createDynamicsCompressor();
    this.compressor.threshold.value = -5;
    this.compressor.knee.value = 8;
    this.compressor.ratio.value = 6;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.18;
    this.master.connect(this.compressor);
    this.compressor.connect(this.context.destination);
    for (const bus of ["music", "sfx", "ambience", "voice", "ui"] as const) {
      const gain = this.context.createGain();
      gain.connect(this.master);
      this.buses.set(bus, gain);
    }
    this.applySettings();
    window.addEventListener("pointerdown", this.unlock, { once: true });
    window.addEventListener("keydown", this.unlock, { once: true });
  }

  public get diagnostics(): AudioDiagnostics {
    return {
      state: this.context?.state ?? "unavailable",
      activeVoices: this.activeSources.length,
      activeLoops: this.loops.size,
      decodedBytes: this.decodedBytes,
      rejectedEvents: this.rejectedEvents,
      currentMusic: this.currentMusic,
      region: this.region
    };
  }

  public get currentSettings(): AudioSettings {
    return { ...this.settings };
  }

  public subscribe(listener: (settings: AudioSettings) => void): () => void {
    this.listeners.add(listener);
    listener(this.currentSettings);
    return () => this.listeners.delete(listener);
  }

  public setSetting(
    setting: Exclude<keyof AudioSettings, "muted">,
    value: number
  ): void {
    this.settings[setting] = clamp(value, 0, 1);
    this.persistSettings();
    this.applySettings();
    this.notifySettings();
  }

  public setMuted(muted: boolean): void {
    this.settings.muted = muted;
    this.persistSettings();
    this.applySettings();
    this.notifySettings();
  }

  public toggleMuted(): void {
    this.setMuted(!this.settings.muted);
    this.play("ui.mute");
  }

  public routeMediaElement(
    element: HTMLMediaElement,
    bus: AudioBus = "sfx"
  ): void {
    if (!this.context || this.mediaSources.has(element)) return;
    const destination = this.buses.get(bus);
    if (!destination) return;
    try {
      const source = this.context.createMediaElementSource(element);
      source.connect(destination);
      this.mediaSources.set(element, source);
    } catch (error) {
      console.warn("Media audio could not be routed through the game mixer.", error);
    }
  }

  public resetSettings(): void {
    this.settings = defaultSettings();
    this.persistSettings();
    this.applySettings();
    this.notifySettings();
    this.play("ui.confirm");
  }

  public play(cueId: AudioCueId, options: AudioPlayOptions = {}): void {
    const definition = AUDIO_CUES[cueId];
    const now = performance.now() / 1000;
    const cooldownKey = `${cueId}:${options.entityId ?? "global"}`;
    if ((this.cooldowns.get(cooldownKey) ?? 0) > now) {
      this.rejectedEvents += 1;
      return;
    }
    this.cooldowns.set(cooldownKey, now + definition.cooldown);
    void this.playCue(cueId, options);
  }

  public startLoop(
    key: string,
    cueId: AudioCueId,
    options: AudioPlayOptions = {}
  ): void {
    if (this.loops.has(key)) return;
    if (this.loops.size >= MAX_LOOPS) {
      const oldest = this.loops.keys().next().value as string | undefined;
      if (oldest) this.stopLoop(oldest);
    }
    void this.startCueLoop(key, cueId, options);
  }

  public stopLoop(key: string, fadeSeconds = 0.35): void {
    const loop = this.loops.get(key);
    if (!loop || !this.context) return;
    this.loops.delete(key);
    const now = this.context.currentTime;
    loop.gain.gain.cancelScheduledValues(now);
    loop.gain.gain.setValueAtTime(loop.gain.gain.value, now);
    loop.gain.gain.linearRampToValueAtTime(0, now + fadeSeconds);
    window.setTimeout(() => {
      try {
        loop.source.stop();
      } catch {
        // The source may already have ended during disposal.
      }
    }, Math.ceil(fadeSeconds * 1000) + 20);
  }

  public updateListener(
    position: AudioPosition,
    forward: AudioPosition,
    up: AudioPosition = { x: 0, y: 1, z: 0 }
  ): void {
    if (!this.context) return;
    const listener = this.context.listener;
    setParam(listener.positionX, position.x, this.context.currentTime);
    setParam(listener.positionY, position.y, this.context.currentTime);
    setParam(listener.positionZ, position.z, this.context.currentTime);
    setParam(listener.forwardX, forward.x, this.context.currentTime);
    setParam(listener.forwardY, forward.y, this.context.currentTime);
    setParam(listener.forwardZ, forward.z, this.context.currentTime);
    setParam(listener.upX, up.x, this.context.currentTime);
    setParam(listener.upY, up.y, this.context.currentTime);
    setParam(listener.upZ, up.z, this.context.currentTime);
    const now = performance.now() / 1000;
    for (const [key, expiry] of this.cooldowns) {
      if (expiry < now - 1) this.cooldowns.delete(key);
    }
  }

  public setRegion(region: WorldRegion): void {
    this.region = region;
    // Region entry must be silent: generated ambience banks are deliberately
    // not stacked as global loops. Local gameplay events and quest music opt in
    // individually, which prevents several long beds from starting together
    // on the first user gesture.
    for (const key of [
      "ambience-meadow",
      "ambience-birds",
      "ambience-stream",
      "ambience-camp",
      "ambience-polar",
      "ambience-city",
      "ambience-citizens"
    ]) {
      this.stopLoop(key);
    }
    this.setTrainPassenger(false);
  }

  public setTrainPassenger(passenger: boolean): void {
    if (passenger === this.trainPassenger) return;
    this.trainPassenger = passenger;
    if (passenger) {
      this.startLoop("train-motion", "train.motion", { gain: 0.18 });
    } else {
      this.stopLoop("train-motion");
    }
  }

  public updateTrainState(state: string, position?: AudioPosition): void {
    if (state === this.trainState) return;
    const previous = this.trainState;
    this.trainState = state;
    if (state === "inactive" || state === "loading") {
      this.stopLoop("train-motion");
      return;
    }
    if (state === "dwell" && previous !== "dwell" && this.trainPassenger) {
      this.play("train.brake", { position });
      this.play("train.bell", { position });
    } else if (
      state === "depart" &&
      previous === "dwell" &&
      this.trainPassenger
    ) {
      this.play("train.bell", { position });
    }
  }

  public syncQuest(snapshot?: QuestSnapshot): void {
    const nextTrack = snapshot ? QUEST_TRACKS[snapshot.phase] : undefined;
    if (nextTrack !== this.currentMusic) this.switchMusic(nextTrack);
    this.lastQuestPhase = snapshot?.phase;
    this.lastDialogueLine = snapshot?.dialogue?.line;
    this.lastQuestProgress = snapshot?.progress ?? -1;
    this.lastWeather = snapshot?.weather;
    this.lastBossPhase = snapshot?.boss?.phase;
  }

  public updateQuest(snapshot?: QuestSnapshot): void {
    const nextTrack = snapshot ? QUEST_TRACKS[snapshot.phase] : undefined;
    if (nextTrack !== this.currentMusic) this.switchMusic(nextTrack);
    if (!snapshot) return;

    if (snapshot.phase !== this.lastQuestPhase) {
      if (snapshot.phase === "briefing") this.playAsset("quest-voice-ilyana", "voice", 0.9);
      if (snapshot.phase === "finale") this.playAsset("quest-voice-daria", "voice", 0.9);
      if (snapshot.phase !== "not_started") this.play("quest.objective");
      if (snapshot.phase === "complete") this.play("quest.complete");
      this.lastQuestPhase = snapshot.phase;
    }
    if (
      snapshot.dialogue &&
      snapshot.dialogue.line !== this.lastDialogueLine
    ) {
      this.play("quest.dialogue");
      this.lastDialogueLine = snapshot.dialogue.line;
    }
    if (snapshot.progress !== this.lastQuestProgress && this.lastQuestProgress >= 0) {
      this.play("quest.activate");
    }
    this.lastQuestProgress = snapshot.progress;
    if (snapshot.weather !== this.lastWeather) {
      if (this.lastWeather !== undefined) {
        this.play("quest.weather");
        if (snapshot.weather === "whiteout") this.play("weather.whiteout");
        if (snapshot.weather === "aurora") this.play("weather.aurora");
      }
      this.lastWeather = snapshot.weather;
    }
    if (snapshot.boss && snapshot.boss.phase !== this.lastBossPhase) {
      if (this.lastBossPhase !== undefined) this.play("quest.bossPhase");
      this.lastBossPhase = snapshot.boss.phase;
    }
  }

  public dispose(): void {
    window.removeEventListener("pointerdown", this.unlock);
    window.removeEventListener("keydown", this.unlock);
    for (const key of [...this.loops.keys()]) this.stopLoop(key, 0);
    for (const active of this.activeSources) {
      try {
        active.source.stop();
      } catch {
        // Already stopped.
      }
    }
    this.activeSources.length = 0;
    void this.context?.close();
  }

  private readonly unlock = (): void => {
    void this.context?.resume().then(() => this.play("ui.confirm"));
  };

  private async playCue(
    cueId: AudioCueId,
    options: AudioPlayOptions
  ): Promise<void> {
    const context = this.context;
    const definition = AUDIO_CUES[cueId];
    if (!context || !this.master || context.state === "closed") return;
    const buffer = await this.decodeAsset(definition.bank);
    if (!buffer) {
      this.rejectedEvents += 1;
      return;
    }
    if (this.activeSources.length >= MAX_ONE_SHOTS) {
      const oldest = this.activeSources.shift();
      try {
        oldest?.source.stop();
      } catch {
        // Already ended.
      }
    }
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value =
      1 + (options.pitch ?? this.randomSigned() * definition.pitch);
    gain.gain.value = definition.gain * (options.gain ?? 1);
    const destination = this.buses.get(definition.bus);
    if (!destination) return;
    if (definition.spatial && options.position) {
      const panner = this.createPanner(options.position, definition.maxDistance);
      source.connect(gain);
      gain.connect(panner);
      panner.connect(destination);
    } else {
      source.connect(gain);
      gain.connect(destination);
    }
    const offset = pick(definition.variants, this.nextRandom());
    const duration = Math.min(
      definition.duration,
      Math.max(0.05, buffer.duration - offset - 0.01)
    );
    const active: ActiveSource = {
      source,
      started: performance.now()
    };
    this.activeSources.push(active);
    source.onended = () => {
      const index = this.activeSources.indexOf(active);
      if (index >= 0) this.activeSources.splice(index, 1);
      source.disconnect();
      gain.disconnect();
    };
    source.start(0, offset, duration);
  }

  private async startCueLoop(
    key: string,
    cueId: AudioCueId,
    options: AudioPlayOptions
  ): Promise<void> {
    const context = this.context;
    const definition = AUDIO_CUES[cueId];
    if (!context || this.loops.has(key) || context.state === "closed") return;
    const buffer = await this.decodeAsset(definition.bank);
    if (!buffer || this.loops.has(key)) return;
    const source = context.createBufferSource();
    const gain = context.createGain();
    const destination = this.buses.get(definition.bus);
    if (!destination) return;
    source.buffer = buffer;
    const offset = definition.variants[0] ?? 0;
    source.loop = true;
    source.loopStart = offset;
    source.loopEnd = Math.min(buffer.duration - 0.02, offset + definition.duration);
    const targetGain = definition.gain * (options.gain ?? 1);
    gain.gain.setValueAtTime(0, context.currentTime);
    gain.gain.linearRampToValueAtTime(targetGain, context.currentTime + 0.6);
    if (definition.spatial && options.position) {
      const panner = this.createPanner(options.position, definition.maxDistance);
      source.connect(gain);
      gain.connect(panner);
      panner.connect(destination);
    } else {
      source.connect(gain);
      gain.connect(destination);
    }
    this.loops.set(key, { source, gain, bank: definition.bank });
    source.start(0, offset);
  }

  private switchMusic(id?: string): void {
    this.stopLoop("quest-music", 0.8);
    this.currentMusic = undefined;
    if (!id) return;
    void this.startAssetLoop("quest-music", id, "music", 0.42).then((started) => {
      if (started) this.currentMusic = id;
    });
  }

  private async startAssetLoop(
    key: string,
    id: string,
    bus: AudioBus,
    volume: number
  ): Promise<boolean> {
    const context = this.context;
    if (!context || this.loops.has(key) || context.state === "closed") return false;
    const buffer = await this.decodeAsset(id);
    const destination = this.buses.get(bus);
    if (!buffer || !destination || this.loops.has(key)) return false;
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    source.loop = true;
    gain.gain.setValueAtTime(0, context.currentTime);
    gain.gain.linearRampToValueAtTime(volume, context.currentTime + 0.8);
    source.connect(gain);
    gain.connect(destination);
    this.loops.set(key, { source, gain, bank: id });
    source.start();
    return true;
  }

  private playAsset(id: string, bus: AudioBus, volume: number): void {
    void (async () => {
      const context = this.context;
      const destination = this.buses.get(bus);
      if (!context || !destination || context.state === "closed") return;
      const buffer = await this.decodeAsset(id);
      if (!buffer) return;
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = buffer;
      gain.gain.value = volume;
      source.connect(gain);
      gain.connect(destination);
      const active = { source, started: performance.now() };
      this.activeSources.push(active);
      source.onended = () => {
        const index = this.activeSources.indexOf(active);
        if (index >= 0) this.activeSources.splice(index, 1);
      };
      source.start();
    })();
  }

  private async decodeAsset(id: string): Promise<AudioBuffer | undefined> {
    const context = this.context;
    if (!context) return undefined;
    const cached = this.decoded.get(id);
    if (cached) {
      cached.lastUsed = performance.now();
      return cached.buffer;
    }
    const pending = this.decoding.get(id);
    if (pending) return pending;
    const sourceData = this.assets.audioData.get(id);
    const source = this.assets.audio.get(id);
    const url = source?.currentSrc || source?.src;
    if (!sourceData && !url) return undefined;
    const encoded = sourceData
      ? Promise.resolve(sourceData.slice(0))
      : fetch(url!).then((response) => {
          if (!response.ok) throw new Error(`Audio bank unavailable: ${id}`);
          return response.arrayBuffer();
        });
    const decoding = encoded
      .then((data) => context.decodeAudioData(data))
      .then((buffer) => {
        const bytes = buffer.length * buffer.numberOfChannels * 4;
        this.evictDecoded(bytes, id);
        this.decoded.set(id, { buffer, bytes, lastUsed: performance.now() });
        this.decodedBytes += bytes;
        return buffer;
      })
      .catch((error: unknown) => {
        console.warn(`Silent audio fallback used for ${id}.`, error);
        return undefined;
      })
      .finally(() => this.decoding.delete(id));
    this.decoding.set(id, decoding);
    return decoding;
  }

  private evictDecoded(incomingBytes: number, keepId: string): void {
    const candidates = [...this.decoded.entries()]
      .filter(([id]) => id !== keepId && ![...this.loops.values()].some((loop) => loop.bank === id))
      .sort((left, right) => left[1].lastUsed - right[1].lastUsed);
    while (
      this.decodedBytes + incomingBytes > MAX_DECODED_BYTES &&
      candidates.length > 0
    ) {
      const next = candidates.shift();
      if (!next) break;
      this.decoded.delete(next[0]);
      this.decodedBytes -= next[1].bytes;
    }
  }

  private createPanner(position: AudioPosition, maxDistance: number): PannerNode {
    const panner = this.context!.createPanner();
    panner.panningModel = "HRTF";
    panner.distanceModel = "inverse";
    panner.refDistance = 2.5;
    panner.maxDistance = maxDistance;
    panner.rolloffFactor = 1.2;
    setParam(panner.positionX, position.x, this.context!.currentTime);
    setParam(panner.positionY, position.y, this.context!.currentTime);
    setParam(panner.positionZ, position.z, this.context!.currentTime);
    return panner;
  }

  private applySettings(): void {
    if (!this.context || !this.master) return;
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(
      this.settings.muted ? 0 : this.settings.master,
      now,
      0.025
    );
    for (const bus of ["music", "sfx", "ambience", "voice", "ui"] as const) {
      this.buses.get(bus)?.gain.setTargetAtTime(this.settings[bus], now, 0.025);
    }
  }

  private persistSettings(): void {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      // Settings remain valid for the current session.
    }
  }

  private notifySettings(): void {
    const snapshot = this.currentSettings;
    this.listeners.forEach((listener) => listener(snapshot));
  }

  private nextRandom(): number {
    this.randomState = (Math.imul(this.randomState, 1664525) + 1013904223) >>> 0;
    return this.randomState / 0x1_0000_0000;
  }

  private randomSigned(): number {
    return this.nextRandom() * 2 - 1;
  }
}

function defaultSettings(): AudioSettings {
  return {
    master: 0.8,
    music: 0.42,
    sfx: 0.9,
    ambience: 0.65,
    voice: 0.9,
    ui: 0.75,
    muted: false
  };
}

function loadSettings(): AudioSettings {
  const defaults = defaultSettings();
  try {
    const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") as
      Partial<AudioSettings>;
    return {
      master: numberSetting(stored.master, defaults.master),
      music: numberSetting(stored.music, defaults.music),
      sfx: numberSetting(stored.sfx, defaults.sfx),
      ambience: numberSetting(stored.ambience, defaults.ambience),
      voice: numberSetting(stored.voice, defaults.voice),
      ui: numberSetting(stored.ui, defaults.ui),
      muted: stored.muted === true
    };
  } catch {
    return defaults;
  }
}

function numberSetting(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? clamp(value, 0, 1)
    : fallback;
}

function setParam(param: AudioParam, value: number, now: number): void {
  param.setValueAtTime(value, now);
}

function pick(values: readonly number[], random: number): number {
  return values[Math.min(values.length - 1, Math.floor(random * values.length))] ?? 0;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
