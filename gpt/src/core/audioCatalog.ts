export type AudioBus = "music" | "sfx" | "ambience" | "voice" | "ui";

export interface AudioCueDefinition {
  bank: string;
  bus: AudioBus;
  variants: readonly number[];
  duration: number;
  gain: number;
  pitch: number;
  cooldown: number;
  spatial: boolean;
  maxDistance: number;
  loop?: boolean;
}

const WINDOWS = [0.35, 5.15, 9.95, 14.75, 19.55, 24.35] as const;

function cue(
  bank: string,
  bus: AudioBus,
  variants: readonly number[] = WINDOWS,
  options: Partial<Omit<AudioCueDefinition, "bank" | "bus" | "variants">> = {}
): AudioCueDefinition {
  return {
    bank: `sfx-bank-${bank}`,
    bus,
    variants,
    duration: options.duration ?? 1.15,
    gain: options.gain ?? 0.8,
    pitch: options.pitch ?? 0.045,
    cooldown: options.cooldown ?? 0.04,
    spatial: options.spatial ?? true,
    maxDistance: options.maxDistance ?? 34,
    loop: options.loop
  };
}

function ambience(bank: string, gain: number): AudioCueDefinition {
  return cue(bank, "ambience", [0], {
    duration: 28,
    gain,
    pitch: 0,
    cooldown: 0,
    spatial: false,
    maxDistance: 0,
    loop: true
  });
}

export const AUDIO_CUES = {
  "footstep.grass.walk": cue("01-grass-walk-run", "sfx", WINDOWS.slice(0, 4), { gain: 0.48 }),
  "footstep.grass.run": cue("01-grass-walk-run", "sfx", WINDOWS.slice(2), { gain: 0.58 }),
  "footstep.grass.sprint": cue("02-grass-sprint-skid", "sfx", WINDOWS.slice(0, 4), { gain: 0.65 }),
  "footstep.grass.skid": cue("02-grass-sprint-skid", "sfx", WINDOWS.slice(3), { gain: 0.72 }),
  "footstep.dirt.walk": cue("03-dirt-path", "sfx", WINDOWS.slice(0, 4), { gain: 0.5 }),
  "footstep.dirt.run": cue("03-dirt-path", "sfx", WINDOWS.slice(2), { gain: 0.62 }),
  "footstep.stone": cue("04-stone-wood", "sfx", WINDOWS.slice(0, 3), { gain: 0.58 }),
  "footstep.wood": cue("04-stone-wood", "sfx", WINDOWS.slice(3), { gain: 0.62 }),
  "footstep.snow.walk": cue("05-snow", "sfx", WINDOWS.slice(0, 4), { gain: 0.58 }),
  "footstep.snow.run": cue("05-snow", "sfx", WINDOWS.slice(2), { gain: 0.68 }),
  "skate.glide": cue("06-ice-skating", "sfx", WINDOWS.slice(0, 3), { duration: 1.8, gain: 0.54 }),
  "skate.turn": cue("06-ice-skating", "sfx", WINDOWS.slice(2, 5), { duration: 1.4, gain: 0.62 }),
  "skate.stop": cue("06-ice-skating", "sfx", WINDOWS.slice(4), { duration: 1.6, gain: 0.72 }),
  "player.jump": cue("07-jump-air", "sfx", WINDOWS.slice(0, 3), { gain: 0.72, spatial: false }),
  "player.air": cue("07-jump-air", "sfx", WINDOWS.slice(2), { gain: 0.46, spatial: false }),
  "player.fall": cue("07-jump-air", "sfx", WINDOWS.slice(4), { duration: 1.7, gain: 0.52, spatial: false }),
  "player.land.light": cue("08-land-fall", "sfx", WINDOWS.slice(0, 2), { gain: 0.62, spatial: false }),
  "player.land.medium": cue("08-land-fall", "sfx", WINDOWS.slice(2, 4), { gain: 0.76, spatial: false }),
  "player.land.heavy": cue("08-land-fall", "sfx", WINDOWS.slice(4), { duration: 1.5, gain: 0.95, spatial: false }),
  "climb.grip": cue("09-climb-grips", "sfx", WINDOWS.slice(0, 4), { gain: 0.6, spatial: false }),
  "climb.boot": cue("09-climb-grips", "sfx", WINDOWS.slice(2), { gain: 0.62, spatial: false }),
  "climb.leap": cue("10-climb-actions", "sfx", WINDOWS.slice(0, 2), { gain: 0.78, spatial: false }),
  "climb.drop": cue("10-climb-actions", "sfx", WINDOWS.slice(2, 4), { gain: 0.68, spatial: false }),
  "climb.top": cue("10-climb-actions", "sfx", WINDOWS.slice(4), { gain: 0.75, spatial: false }),
  "player.cloth": cue("11-aether-cloth", "sfx", WINDOWS, { gain: 0.34, spatial: false, cooldown: 0.3 }),
  "effort.move": cue("12-aether-efforts-move", "voice", WINDOWS.slice(0, 4), { gain: 0.62, spatial: false, cooldown: 0.4 }),
  "effort.exhausted": cue("12-aether-efforts-move", "voice", WINDOWS.slice(4), { gain: 0.72, spatial: false, cooldown: 1 }),
  "effort.hurt": cue("13-aether-efforts-damage", "voice", WINDOWS.slice(0, 4), { gain: 0.8, spatial: false, cooldown: 0.4 }),
  "effort.ko": cue("13-aether-efforts-damage", "voice", WINDOWS.slice(4, 5), { duration: 1.7, gain: 0.9, spatial: false }),
  "effort.revive": cue("13-aether-efforts-damage", "voice", WINDOWS.slice(5), { duration: 1.5, gain: 0.72, spatial: false }),
  "combat.basic.1": cue("14-cryo-basic-combo", "sfx", WINDOWS.slice(0, 2), { gain: 0.82, spatial: false }),
  "combat.basic.2": cue("14-cryo-basic-combo", "sfx", WINDOWS.slice(1, 3), { gain: 0.84, spatial: false }),
  "combat.basic.3": cue("14-cryo-basic-combo", "sfx", WINDOWS.slice(2, 4), { gain: 0.88, spatial: false }),
  "combat.basic.4": cue("14-cryo-basic-combo", "sfx", WINDOWS.slice(4), { gain: 0.96, spatial: false }),
  "combat.charge.start": cue("15-cryo-charge", "sfx", WINDOWS.slice(0, 2), { duration: 1.5, gain: 0.72, spatial: false }),
  "combat.charge.release": cue("15-cryo-charge", "sfx", WINDOWS.slice(2), { duration: 1.5, gain: 0.95, spatial: false }),
  "combat.skill.vanish": cue("16-frost-step", "sfx", WINDOWS.slice(0, 2), { gain: 0.9, spatial: false }),
  "combat.skill.dash": cue("16-frost-step", "sfx", WINDOWS.slice(2, 4), { duration: 1.35, gain: 0.82, spatial: false }),
  "combat.skill.arrive": cue("16-frost-step", "sfx", WINDOWS.slice(4), { gain: 1, spatial: false }),
  "combat.burst.cast": cue("17-burst-open", "sfx", WINDOWS.slice(0, 3), { duration: 1.8, gain: 0.95, spatial: false }),
  "combat.burst.open": cue("17-burst-open", "sfx", WINDOWS.slice(3), { duration: 2, gain: 1, spatial: false }),
  "combat.burst.pulse": cue("18-burst-impacts", "sfx", WINDOWS.slice(0, 3), { gain: 0.76, cooldown: 0.25 }),
  "combat.burst.meteor": cue("18-burst-impacts", "sfx", WINDOWS.slice(2, 5), { gain: 0.9, cooldown: 0.18 }),
  "combat.burst.final": cue("18-burst-impacts", "sfx", WINDOWS.slice(4), { duration: 1.8, gain: 1 }),
  "combat.projectile.fly": cue("19-cryo-projectiles", "sfx", WINDOWS.slice(0, 2), { gain: 0.44, cooldown: 0.08 }),
  "combat.projectile.hit": cue("19-cryo-projectiles", "sfx", WINDOWS.slice(2, 4), { gain: 0.82, cooldown: 0.03 }),
  "combat.freeze": cue("19-cryo-projectiles", "sfx", WINDOWS.slice(3, 5), { gain: 0.9 }),
  "combat.shatter": cue("19-cryo-projectiles", "sfx", WINDOWS.slice(4), { gain: 0.98 }),
  "ui.target": cue("20-combat-feedback", "ui", WINDOWS.slice(0, 2), { gain: 0.66, spatial: false }),
  "ui.targetLost": cue("20-combat-feedback", "ui", WINDOWS.slice(1, 3), { gain: 0.5, spatial: false }),
  "ui.energyReady": cue("20-combat-feedback", "ui", WINDOWS.slice(2, 4), { gain: 0.74, spatial: false }),
  "ui.cooldown": cue("20-combat-feedback", "ui", WINDOWS.slice(4), { gain: 0.55, spatial: false, cooldown: 0.2 }),
  "enemy.hilichurl.idle": cue("21-hilichurl-life", "voice", WINDOWS.slice(0, 2), { gain: 0.6, cooldown: 2 }),
  "enemy.hilichurl.alert": cue("21-hilichurl-life", "voice", WINDOWS.slice(2, 4), { gain: 0.78, cooldown: 1 }),
  "enemy.hilichurl.step": cue("21-hilichurl-life", "sfx", WINDOWS.slice(4), { gain: 0.52, cooldown: 0.25 }),
  "enemy.hilichurl.attack": cue("22-hilichurl-combat", "voice", WINDOWS.slice(0, 2), { gain: 0.84 }),
  "enemy.hilichurl.hit": cue("22-hilichurl-combat", "voice", WINDOWS.slice(2, 4), { gain: 0.78 }),
  "enemy.hilichurl.frozen": cue("22-hilichurl-combat", "sfx", WINDOWS.slice(3, 5), { gain: 0.8 }),
  "enemy.hilichurl.death": cue("22-hilichurl-combat", "voice", WINDOWS.slice(4), { duration: 1.5, gain: 0.9 }),
  "enemy.slime.idle": cue("23-slime-life", "voice", WINDOWS.slice(0, 2), { gain: 0.55, cooldown: 2 }),
  "enemy.slime.step": cue("23-slime-life", "sfx", WINDOWS.slice(2, 5), { gain: 0.62, cooldown: 0.3 }),
  "enemy.slime.attack": cue("24-slime-combat", "sfx", WINDOWS.slice(0, 2), { gain: 0.84 }),
  "enemy.slime.hit": cue("24-slime-combat", "sfx", WINDOWS.slice(2, 4), { gain: 0.78 }),
  "enemy.slime.frozen": cue("24-slime-combat", "sfx", WINDOWS.slice(3, 5), { gain: 0.84 }),
  "enemy.slime.death": cue("24-slime-combat", "sfx", WINDOWS.slice(4), { duration: 1.5, gain: 0.88 }),
  "enemy.mitachurl.idle": cue("25-mitachurl-life", "voice", WINDOWS.slice(0, 2), { gain: 0.66, cooldown: 2 }),
  "enemy.mitachurl.alert": cue("25-mitachurl-life", "voice", WINDOWS.slice(2, 4), { gain: 0.9, cooldown: 1 }),
  "enemy.mitachurl.step": cue("25-mitachurl-life", "sfx", WINDOWS.slice(3), { gain: 0.8, cooldown: 0.35 }),
  "enemy.mitachurl.attack": cue("26-mitachurl-combat", "voice", WINDOWS.slice(0, 2), { gain: 0.95 }),
  "enemy.mitachurl.hit": cue("26-mitachurl-combat", "voice", WINDOWS.slice(2, 4), { gain: 0.86 }),
  "enemy.mitachurl.frozen": cue("26-mitachurl-combat", "sfx", WINDOWS.slice(3, 5), { gain: 0.9 }),
  "enemy.mitachurl.death": cue("26-mitachurl-combat", "voice", WINDOWS.slice(4), { duration: 1.7, gain: 1 }),
  "world.camp": ambience("27-camp-props", 0.28),
  "world.meadow": ambience("28-meadow-wind", 0.34),
  "world.stream": ambience("29-water-bridge", 0.32),
  "world.fauna": cue("30-fauna", "ambience", WINDOWS, { gain: 0.42, cooldown: 3, maxDistance: 40 }),
  "world.birds": ambience("31-birds-foliage", 0.24),
  "spring.compress": cue("32-spring-transition", "sfx", WINDOWS.slice(0, 2), { gain: 0.9, spatial: false }),
  "spring.launch": cue("32-spring-transition", "sfx", WINDOWS.slice(1, 3), { duration: 2, gain: 1, spatial: false }),
  "spring.whiteout": cue("32-spring-transition", "sfx", WINDOWS.slice(3, 5), { duration: 2.2, gain: 0.86, spatial: false }),
  "spring.arrival": cue("32-spring-transition", "sfx", WINDOWS.slice(4), { duration: 2, gain: 0.94, spatial: false }),
  "world.polar": ambience("33-polar-weather", 0.38),
  "weather.whiteout": cue("33-polar-weather", "ambience", WINDOWS.slice(2, 4), { duration: 3, gain: 0.56, spatial: false, cooldown: 1 }),
  "weather.aurora": cue("33-polar-weather", "ambience", WINDOWS.slice(4), { duration: 3, gain: 0.44, spatial: false, cooldown: 1 }),
  "world.city": ambience("34-snezhnaya-city", 0.31),
  "world.citizens": ambience("35-citizens", 0.23),
  "train.motion": ambience("36-train-motion", 0.44),
  "train.brake": cue("36-train-motion", "sfx", WINDOWS.slice(4), { duration: 2, gain: 0.72, maxDistance: 70 }),
  "train.bell": cue("37-station-ui", "sfx", WINDOWS.slice(0, 2), { gain: 0.82, maxDistance: 80 }),
  "train.door": cue("37-station-ui", "sfx", WINDOWS.slice(1, 3), { gain: 0.7 }),
  "train.board": cue("37-station-ui", "sfx", WINDOWS.slice(2, 4), { gain: 0.72, spatial: false }),
  "train.exit": cue("37-station-ui", "sfx", WINDOWS.slice(3, 5), { gain: 0.68, spatial: false }),
  "ui.hover": cue("37-station-ui", "ui", WINDOWS.slice(2, 4), { gain: 0.34, spatial: false, cooldown: 0.08 }),
  "ui.confirm": cue("37-station-ui", "ui", WINDOWS.slice(3, 5), { gain: 0.62, spatial: false }),
  "ui.error": cue("37-station-ui", "ui", WINDOWS.slice(4), { gain: 0.54, spatial: false, cooldown: 0.2 }),
  "ui.menu": cue("37-station-ui", "ui", WINDOWS.slice(1, 4), { gain: 0.5, spatial: false }),
  "ui.mute": cue("37-station-ui", "ui", WINDOWS.slice(5), { gain: 0.52, spatial: false }),
  "quest.dialogue": cue("38-quest-boss-finale", "ui", WINDOWS.slice(0, 2), { gain: 0.46, spatial: false }),
  "quest.objective": cue("38-quest-boss-finale", "ui", WINDOWS.slice(1, 3), { gain: 0.68, spatial: false }),
  "quest.weather": cue("38-quest-boss-finale", "sfx", WINDOWS.slice(2, 4), { duration: 1.8, gain: 0.82, spatial: false }),
  "quest.activate": cue("38-quest-boss-finale", "sfx", WINDOWS.slice(3, 5), { duration: 1.6, gain: 0.9 }),
  "quest.bossPhase": cue("38-quest-boss-finale", "sfx", WINDOWS.slice(4, 5), { duration: 2, gain: 1, spatial: false }),
  "quest.complete": cue("38-quest-boss-finale", "ui", WINDOWS.slice(5), { duration: 2.5, gain: 0.95, spatial: false })
} as const satisfies Record<string, AudioCueDefinition>;

export type AudioCueId = keyof typeof AUDIO_CUES;

export const AUDIO_BANK_IDS = [
  ...new Set(Object.values(AUDIO_CUES).map((definition) => definition.bank))
] as readonly string[];

export const AUDIO_WINDOW_COUNT = 38 * WINDOWS.length;
