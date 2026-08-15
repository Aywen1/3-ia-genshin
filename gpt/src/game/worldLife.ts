import {
  Color3,
  Color4,
  DynamicTexture,
  MeshBuilder,
  ParticleSystem,
  Quaternion,
  StandardMaterial,
  TransformNode,
  Vector3
} from "@babylonjs/core";
import type {
  AbstractMesh,
  AnimationGroup,
  AssetContainer,
  Scene
} from "@babylonjs/core";
import type { RuntimeAssets } from "../core/contracts";
import { groundModelHierarchy } from "./modelNormalization";

type FaunaState = "idle" | "observe" | "graze" | "wander" | "flee" | "return";
type FaunaSpecies = (typeof FAUNA_SPECS)[number]["id"];

interface ProceduralAnimalParts {
  head: TransformNode;
  tail: TransformNode;
  legs: TransformNode[];
}

interface FaunaAgent {
  root: TransformNode;
  species: FaunaSpecies;
  home: Vector3;
  target: Vector3;
  state: FaunaState;
  stateTime: number;
  speed: number;
  phase: number;
  walk?: AnimationGroup;
  run?: AnimationGroup;
  procedural?: ProceduralAnimalParts;
}

interface BirdAgent {
  root: TransformNode;
  leftWing: TransformNode;
  rightWing: TransformNode;
  phase: number;
  radius: number;
  height: number;
  speed: number;
}

export interface WorldLifeDiagnostics {
  activeFauna: number;
  birds: number;
  particles: number;
}

const FAUNA_SPECS = [
  {
    id: "wild-fox",
    color: new Color3(0.76, 0.28, 0.09),
    scale: 0.62,
    walkSpeed: 1.75,
    fleeSpeed: 5.8
  },
  {
    id: "meadow-rabbit",
    color: new Color3(0.84, 0.78, 0.67),
    scale: 0.42,
    walkSpeed: 1.45,
    fleeSpeed: 6.4
  },
  {
    id: "red-squirrel",
    color: new Color3(0.56, 0.2, 0.08),
    scale: 0.34,
    walkSpeed: 1.55,
    fleeSpeed: 5.9
  },
  {
    id: "wild-boar",
    color: new Color3(0.22, 0.16, 0.12),
    scale: 0.68,
    walkSpeed: 1.25,
    fleeSpeed: 4.8
  }
] as const;

const FAUNA_HOMES = [
  new Vector3(-12, 0, 23),
  new Vector3(15, 0, 27),
  new Vector3(-79, 0, 47),
  new Vector3(88, 0, -36),
  new Vector3(39, 0, -67),
  new Vector3(-92, 0, -30),
  new Vector3(70, 0, 91),
  new Vector3(-44, 0, 83),
  new Vector3(16, 0, 72),
  new Vector3(-57, 0, -69),
  new Vector3(82, 0, 29),
  new Vector3(-31, 0, 102),
  new Vector3(54, 0, -94),
  new Vector3(-104, 0, 61),
  new Vector3(101, 0, 70),
  new Vector3(-73, 0, -87)
];

export class WorldLife {
  public readonly shadowCasters: AbstractMesh[] = [];

  private readonly fauna: FaunaAgent[] = [];
  private readonly birds: BirdAgent[] = [];
  private readonly particleSystems: ParticleSystem[] = [];
  private readonly textures: DynamicTexture[] = [];
  private elapsed = 0;
  private particleDensity = 0.68;
  private faunaDistance = 72;
  private active = true;

  public constructor(
    private readonly scene: Scene,
    assets: RuntimeAssets,
    private readonly sampleHeight: (x: number, z: number) => number
  ) {
    this.createFauna(assets);
    this.createBirds();
    this.createParticles();
  }

  public get diagnostics(): WorldLifeDiagnostics {
    if (!this.active) {
      return { activeFauna: 0, birds: 0, particles: 0 };
    }
    return {
      activeFauna: this.fauna.filter((agent) => agent.root.isEnabled()).length,
      birds: this.birds.length,
      particles: this.particleSystems.reduce(
        (total, system) => total + system.getActiveCount(),
        0
      )
    };
  }

  public applyQuality(particleDensity: number, faunaDistance: number): void {
    this.particleDensity = particleDensity;
    this.faunaDistance = faunaDistance;
    this.particleSystems.forEach((system) => {
      const baseRate = Number(system.metadata?.baseRate ?? system.emitRate);
      system.emitRate = Math.round(baseRate * particleDensity);
    });
  }

  public update(deltaSeconds: number, playerPosition: Vector3): void {
    if (!this.active) return;
    this.elapsed += deltaSeconds;
    this.updateFauna(deltaSeconds, playerPosition);
    this.updateBirds(deltaSeconds);
  }

  public setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    this.fauna.forEach((agent) => agent.root.setEnabled(active));
    this.birds.forEach((bird) => bird.root.setEnabled(active));
    this.particleSystems.forEach((system) => {
      if (active) system.start();
      else system.stop();
    });
  }

  public dispose(): void {
    this.particleSystems.forEach((system) => system.dispose());
    this.textures.forEach((texture) => texture.dispose());
    this.fauna.forEach((agent) => agent.root.dispose());
    this.birds.forEach((bird) => bird.root.dispose());
  }

  private createFauna(assets: RuntimeAssets): void {
    FAUNA_HOMES.forEach((home, index) => {
      const spec = FAUNA_SPECS[index % FAUNA_SPECS.length]!;
      const root = new TransformNode(`${spec.id}-${index}`, this.scene);
      const visualRoot = new TransformNode(`${root.name}-visual`, this.scene);
      visualRoot.parent = root;
      const animations = this.instantiateFaunaAsset(
        visualRoot,
        assets.containers.get(spec.id),
        `${spec.id}-${index}`
      );
      const procedural =
        visualRoot.getChildMeshes(false).length === 0
          ? this.createFallbackAnimal(visualRoot, spec.id, spec.color)
          : undefined;
      groundModelHierarchy(visualRoot);
      root.scaling.setAll(spec.scale);
      root.position.set(home.x, this.sampleHeight(home.x, home.z), home.z);
      root.rotationQuaternion = Quaternion.Identity();
      const animalMeshes = root.getChildMeshes(false);
      animalMeshes.forEach((mesh) => {
        mesh.receiveShadows = true;
      });
      const faunaCasters = assets.containers.has(spec.id)
        ? animalMeshes.slice(0, 2)
        : animalMeshes.filter(
            (mesh) => mesh.name.includes("-body") || mesh.name.includes("-head")
          );
      this.shadowCasters.push(...faunaCasters);
      const target = home.clone();
      target.x += Math.sin(index * 2.4) * 7;
      target.z += Math.cos(index * 1.7) * 7;
      this.fauna.push({
        root,
        species: spec.id,
        home: home.clone(),
        target,
        state: "idle",
        stateTime: 1.5 + (index % 4),
        speed: 0,
        phase: index * 1.3,
        walk: animations.find((group) => /walk/i.test(group.name)),
        run: animations.find((group) => /run/i.test(group.name)),
        procedural
      });
    });
  }

  private instantiateFaunaAsset(
    parent: TransformNode,
    container: AssetContainer | undefined,
    prefix: string
  ): AnimationGroup[] {
    if (!container) return [];
    const entries = container.instantiateModelsToScene(
      (name) => `${prefix}-${name}`,
      false
    );
    entries.rootNodes.forEach((node) => {
      node.parent = parent;
    });
    entries.animationGroups.forEach((group) => {
      group.enableBlending = true;
      group.blendingSpeed = 0.08;
      group.stop();
    });
    return entries.animationGroups;
  }

  private createFallbackAnimal(
    root: TransformNode,
    species: FaunaSpecies,
    color: Color3
  ): ProceduralAnimalParts {
    const material = new StandardMaterial(`${root.name}-fur`, this.scene);
    material.diffuseColor = color;
    material.specularColor = new Color3(0.06, 0.05, 0.04);
    material.roughness = 0.9;
    const body = MeshBuilder.CreateSphere(
      `${root.name}-body`,
      { diameter: 1.2, segments: 10 },
      this.scene
    );
    body.parent = root;
    body.scaling.set(
      species === "wild-boar" ? 1.42 : 1.15,
      species === "meadow-rabbit" ? 0.82 : 0.72,
      species === "wild-boar" ? 0.78 : 0.64
    );
    body.position.y = 0.52;
    body.material = material;
    const head = MeshBuilder.CreateSphere(
      `${root.name}-head`,
      { diameter: 0.62, segments: 9 },
      this.scene
    );
    head.parent = root;
    head.position.set(0, species === "wild-boar" ? 0.64 : 0.72, 0.55);
    head.scaling.setAll(species === "wild-boar" ? 1.12 : 1);
    head.material = material;
    if (species !== "wild-boar") [-1, 1].forEach((side) => {
      const ear = MeshBuilder.CreateCylinder(
        `${root.name}-ear-${side}`,
        {
          height: species === "meadow-rabbit" ? 0.78 : 0.46,
          diameterTop: 0.06,
          diameterBottom: species === "meadow-rabbit" ? 0.13 : 0.16,
          tessellation: 7
        },
        this.scene
      );
      ear.parent = root;
      ear.position.set(
        side * 0.16,
        species === "meadow-rabbit" ? 1.29 : 1.12,
        0.54
      );
      ear.rotation.z = side * -0.14;
      ear.material = material;
    });
    const tail = new TransformNode(`${root.name}-tail-pivot`, this.scene);
    tail.parent = root;
    tail.position.set(0, 0.64, -0.55);
    if (species === "red-squirrel") {
      for (let index = 0; index < 4; index += 1) {
        const tuft = MeshBuilder.CreateSphere(
          `${root.name}-tail-tuft-${index}`,
          { diameter: 0.5 - index * 0.045, segments: 8 },
          this.scene
        );
        tuft.parent = tail;
        tuft.position.set(0, 0.18 + index * 0.25, -index * 0.12);
        tuft.scaling.z = 0.72;
        tuft.material = material;
      }
      tail.rotation.x = -0.42;
    } else {
      const tailMesh = MeshBuilder.CreateSphere(
        `${root.name}-tail`,
        {
          diameter:
            species === "wild-fox" ? 0.54 : species === "meadow-rabbit" ? 0.32 : 0.22,
          segments: 8
        },
        this.scene
      );
      tailMesh.parent = tail;
      tailMesh.position.z = -0.18;
      tailMesh.scaling.z = species === "wild-fox" ? 1.9 : 1;
      tailMesh.material = material;
    }

    if (species === "wild-boar") {
      const snout = MeshBuilder.CreateCylinder(
        `${root.name}-snout`,
        { height: 0.34, diameter: 0.34, tessellation: 9 },
        this.scene
      );
      snout.parent = head;
      snout.position.z = 0.38;
      snout.rotation.x = Math.PI / 2;
      snout.material = material;
    }

    const legs: TransformNode[] = [];
    [
      [-0.34, 0.33],
      [0.34, 0.33],
      [-0.34, -0.33],
      [0.34, -0.33]
    ].forEach(([x, z], index) => {
      const pivot = new TransformNode(`${root.name}-leg-pivot-${index}`, this.scene);
      pivot.parent = root;
      pivot.position.set(x ?? 0, 0.39, z ?? 0);
      const leg = MeshBuilder.CreateCylinder(
        `${root.name}-leg-${index}`,
        {
          height: species === "meadow-rabbit" ? 0.5 : 0.56,
          diameterTop: 0.09,
          diameterBottom: 0.105,
          tessellation: 7
        },
        this.scene
      );
      leg.parent = pivot;
      leg.position.y = -0.24;
      leg.material = material;
      legs.push(pivot);
    });
    return { head, tail, legs };
  }

  private updateFauna(deltaSeconds: number, playerPosition: Vector3): void {
    this.fauna.forEach((agent, index) => {
      const playerDistance = Vector3.DistanceSquared(agent.root.position, playerPosition);
      const enabled = playerDistance <= this.faunaDistance * this.faunaDistance;
      agent.root.setEnabled(enabled);
      if (!enabled) return;

      agent.phase += deltaSeconds * (1.4 + agent.speed);
      agent.stateTime -= deltaSeconds;
      if (playerDistance < 11 * 11) {
        agent.state = "flee";
        agent.stateTime = 2.5;
        const away = agent.root.position.subtract(playerPosition);
        away.y = 0;
        if (away.lengthSquared() < 0.01) away.set(1, 0, 0);
        away.normalize().scaleInPlace(18);
        agent.target.copyFrom(agent.root.position).addInPlace(away);
      } else if (agent.stateTime <= 0) {
        if (agent.state === "flee") {
          agent.state = "return";
          agent.target.copyFrom(agent.home);
          agent.stateTime = 5;
        } else if (agent.state === "return") {
          agent.state = "idle";
          agent.stateTime = 2 + (index % 3);
        } else if (
          agent.state === "idle" ||
          agent.state === "observe" ||
          agent.state === "graze"
        ) {
          const nextState =
            agent.state === "idle"
              ? index % 3 === 0
                ? "observe"
                : index % 3 === 1
                  ? "graze"
                  : "wander"
              : "wander";
          agent.state = nextState;
          agent.stateTime =
            nextState === "wander"
              ? 4 + ((index * 7) % 4)
              : nextState === "graze"
                ? 3.8
                : 2.2;
          const angle = agent.phase + index * 1.7;
          agent.target.set(
            agent.home.x + Math.sin(angle) * (5 + (index % 4) * 2),
            0,
            agent.home.z + Math.cos(angle * 0.83) * (5 + (index % 3) * 2)
          );
        } else {
          agent.state = "idle";
          agent.stateTime = 2.4;
        }
      }

      const spec = FAUNA_SPECS.find((candidate) => candidate.id === agent.species)!;
      agent.speed =
        agent.state === "flee"
          ? spec.fleeSpeed
          : agent.state === "wander" || agent.state === "return"
            ? spec.walkSpeed
            : 0;
      const direction = agent.target.subtract(agent.root.position);
      direction.y = 0;
      if (agent.speed > 0 && direction.lengthSquared() > 0.12) {
        direction.normalize();
        agent.root.position.addInPlace(direction.scale(agent.speed * deltaSeconds));
        const targetRotation = Quaternion.FromEulerAngles(
          0,
          Math.atan2(direction.x, direction.z),
          0
        );
        agent.root.rotationQuaternion = Quaternion.Slerp(
          agent.root.rotationQuaternion ?? Quaternion.Identity(),
          targetRotation,
          1 - Math.exp(-8 * deltaSeconds)
        );
      }
      agent.root.position.x = Math.max(-118, Math.min(118, agent.root.position.x));
      agent.root.position.z = Math.max(-118, Math.min(118, agent.root.position.z));
      agent.root.position.y =
        this.sampleHeight(agent.root.position.x, agent.root.position.z) +
        (agent.speed > 0
          ? Math.abs(Math.sin(agent.phase * 5)) * 0.08
          : (Math.sin(agent.phase) + 1) * 0.0075);
      this.applyFaunaAnimation(agent);
      this.applyProceduralAnimalAnimation(agent);
    });
  }

  private applyFaunaAnimation(agent: FaunaAgent): void {
    const desired = agent.state === "flee" ? agent.run : agent.speed > 0 ? agent.walk : undefined;
    [agent.walk, agent.run].forEach((clip) => {
      if (!clip) return;
      if (clip === desired) {
        if (!clip.isPlaying) clip.start(true);
        clip.speedRatio = agent.state === "flee" ? 1.25 : 0.8;
      } else if (clip.isPlaying) {
        clip.stop(true);
      }
    });
  }

  private applyProceduralAnimalAnimation(agent: FaunaAgent): void {
    const parts = agent.procedural;
    if (!parts) return;
    const gait = agent.speed > 0 ? Math.sin(agent.phase * 7.5) : 0;
    parts.legs.forEach((leg, index) => {
      leg.rotation.x = gait * (index % 2 === 0 ? 0.42 : -0.42);
    });
    parts.tail.rotation.z =
      Math.sin(this.elapsed * 3.1 + agent.phase) *
      (agent.state === "flee" ? 0.25 : 0.11);
    parts.head.rotation.x =
      agent.state === "graze"
        ? 0.72 + Math.sin(this.elapsed * 1.7 + agent.phase) * 0.12
        : agent.state === "observe"
          ? -0.12 + Math.sin(this.elapsed * 1.1 + agent.phase) * 0.05
          : 0;
  }

  private createBirds(): void {
    for (let index = 0; index < 18; index += 1) {
      const root = new TransformNode(`bird-${index}`, this.scene);
      const bodyMaterial = new StandardMaterial(`bird-material-${index}`, this.scene);
      bodyMaterial.diffuseColor =
        index % 3 === 0 ? new Color3(0.85, 0.9, 0.93) : new Color3(0.12, 0.16, 0.2);
      bodyMaterial.emissiveColor = bodyMaterial.diffuseColor.scale(0.12);
      bodyMaterial.specularColor = Color3.Black();
      bodyMaterial.backFaceCulling = false;
      const leftWing = new TransformNode(`bird-left-wing-${index}`, this.scene);
      const rightWing = new TransformNode(`bird-right-wing-${index}`, this.scene);
      leftWing.parent = root;
      rightWing.parent = root;
      const body = MeshBuilder.CreateSphere(
        `bird-body-${index}`,
        { diameter: 0.48, segments: 7 },
        this.scene
      );
      body.parent = root;
      body.scaling.set(0.72, 0.5, 1.28);
      body.material = bodyMaterial;
      const head = MeshBuilder.CreateSphere(
        `bird-head-${index}`,
        { diameter: 0.24, segments: 7 },
        this.scene
      );
      head.parent = root;
      head.position.set(0, 0.04, 0.34);
      head.material = bodyMaterial;
      const left = MeshBuilder.CreateBox(
        `bird-left-${index}`,
        { width: 1.05, height: 0.055, depth: 0.28 },
        this.scene
      );
      const right = left.clone(`bird-right-${index}`);
      left.parent = leftWing;
      right.parent = rightWing;
      left.position.x = -0.5;
      right.position.x = 0.5;
      left.material = bodyMaterial;
      right.material = bodyMaterial;
      root.scaling.setAll(0.62 + (index % 4) * 0.07);
      this.birds.push({
        root,
        leftWing,
        rightWing,
        phase: index * 0.72,
        radius: 32 + (index % 6) * 6,
        height: 20 + (index % 5) * 5,
        speed: 0.11 + (index % 4) * 0.014
      });
    }
  }

  private updateBirds(deltaSeconds: number): void {
    this.birds.forEach((bird, index) => {
      bird.phase += deltaSeconds * bird.speed;
      const groupOffset =
        index < 6
          ? new Vector3(22, 0, 30)
          : index < 12
            ? new Vector3(-42, 0, -8)
            : new Vector3(58, 0, -46);
      const angle = bird.phase + (index % 6) * 0.15;
      const x = groupOffset.x + Math.sin(angle) * bird.radius;
      const z = groupOffset.z + Math.cos(angle * 0.88) * bird.radius * 0.7;
      bird.root.position.set(
        x,
        bird.height + Math.sin(angle * 2.3 + index) * 2.4,
        z
      );
      const nextX = groupOffset.x + Math.sin(angle + 0.02) * bird.radius;
      const nextZ =
        groupOffset.z + Math.cos((angle + 0.02) * 0.88) * bird.radius * 0.7;
      bird.root.rotationQuaternion = Quaternion.FromEulerAngles(
        0,
        Math.atan2(nextX - x, nextZ - z),
        0
      );
      const flap = Math.sin(this.elapsed * 7.5 + index * 0.8) * 0.58;
      bird.leftWing.rotation.z = flap;
      bird.rightWing.rotation.z = -flap;
    });
  }

  private createParticles(): void {
    const leafTexture = this.createParticleTexture(
      "leaf-particle",
      "#cdea74",
      (context) => {
        context.beginPath();
        context.arc(16, 16, 9, 0, Math.PI * 2);
        context.fill();
      }
    );
    const moteTexture = this.createParticleTexture(
      "mote-particle",
      "#fff8b5",
      (context) => {
        const gradient = context.createRadialGradient(16, 16, 0, 16, 16, 14);
        gradient.addColorStop(0, "rgba(255,255,220,1)");
        gradient.addColorStop(0.35, "rgba(255,244,166,.75)");
        gradient.addColorStop(1, "rgba(255,244,166,0)");
        context.fillStyle = gradient;
        context.fillRect(0, 0, 32, 32);
      }
    );
    const foamTexture = this.createParticleTexture(
      "foam-particle",
      "#e8fbff",
      (context) => {
        context.beginPath();
        context.arc(16, 16, 9, 0, Math.PI * 2);
        context.fill();
      }
    );
    const petalTexture = this.createParticleTexture(
      "petal-particle",
      "#ffd2e9",
      (context) => {
        context.beginPath();
        context.arc(16, 16, 8, 0, Math.PI * 2);
        context.fill();
      }
    );

    this.addParticleSystem({
      name: "wind-leaves",
      texture: leafTexture,
      capacity: 180,
      rate: 28,
      emitter: new Vector3(0, 11, 0),
      minBox: new Vector3(-96, -6, -96),
      maxBox: new Vector3(96, 9, 96),
      minSize: 0.12,
      maxSize: 0.34,
      life: [4, 9],
      direction: [new Vector3(0.7, -0.25, 0.35), new Vector3(2.1, 0.2, 1.2)],
      color: [new Color4(0.68, 0.92, 0.3, 0.7), new Color4(0.95, 0.78, 0.28, 0.5)]
    });
    this.addParticleSystem({
      name: "pollen-and-fireflies",
      texture: moteTexture,
      capacity: 360,
      rate: 70,
      emitter: new Vector3(0, 5, 0),
      minBox: new Vector3(-86, -4, -86),
      maxBox: new Vector3(86, 7, 86),
      minSize: 0.045,
      maxSize: 0.13,
      life: [3, 7],
      direction: [new Vector3(-0.15, 0.02, -0.15), new Vector3(0.2, 0.32, 0.2)],
      color: [new Color4(1, 0.94, 0.55, 0.2), new Color4(0.72, 0.96, 1, 0.68)]
    });
    this.addParticleSystem({
      name: "stream-foam",
      texture: foamTexture,
      capacity: 160,
      rate: 34,
      emitter: new Vector3(-56, 0.2, 15),
      minBox: new Vector3(-18, -0.1, -68),
      maxBox: new Vector3(18, 0.35, 68),
      minSize: 0.06,
      maxSize: 0.2,
      life: [1.5, 3.6],
      direction: [new Vector3(-0.12, 0.05, -0.4), new Vector3(0.12, 0.22, -0.8)],
      color: [new Color4(0.75, 0.96, 1, 0.25), new Color4(1, 1, 1, 0.82)]
    });
    this.addParticleSystem({
      name: "flower-petals",
      texture: petalTexture,
      capacity: 140,
      rate: 24,
      emitter: new Vector3(38, 7, 58),
      minBox: new Vector3(-34, -4, -32),
      maxBox: new Vector3(34, 7, 32),
      minSize: 0.08,
      maxSize: 0.22,
      life: [4, 8],
      direction: [new Vector3(-0.4, -0.05, -0.2), new Vector3(1.1, 0.24, 0.8)],
      color: [new Color4(1, 0.72, 0.86, 0.42), new Color4(0.9, 0.74, 1, 0.68)]
    });
  }

  private createParticleTexture(
    name: string,
    fill: string,
    draw: (context: ReturnType<DynamicTexture["getContext"]>) => void
  ): DynamicTexture {
    const texture = new DynamicTexture(name, { width: 32, height: 32 }, this.scene, false);
    const context = texture.getContext();
    context.clearRect(0, 0, 32, 32);
    context.fillStyle = fill;
    draw(context);
    texture.hasAlpha = true;
    texture.update(false);
    this.textures.push(texture);
    return texture;
  }

  private addParticleSystem(options: {
    name: string;
    texture: DynamicTexture;
    capacity: number;
    rate: number;
    emitter: Vector3;
    minBox: Vector3;
    maxBox: Vector3;
    minSize: number;
    maxSize: number;
    life: [number, number];
    direction: [Vector3, Vector3];
    color: [Color4, Color4];
  }): void {
    const system = new ParticleSystem(options.name, options.capacity, this.scene);
    system.particleTexture = options.texture;
    system.emitter = options.emitter;
    system.minEmitBox = options.minBox;
    system.maxEmitBox = options.maxBox;
    system.minSize = options.minSize;
    system.maxSize = options.maxSize;
    system.minLifeTime = options.life[0];
    system.maxLifeTime = options.life[1];
    system.direction1 = options.direction[0];
    system.direction2 = options.direction[1];
    system.color1 = options.color[0];
    system.color2 = options.color[1];
    system.colorDead = new Color4(options.color[0].r, options.color[0].g, options.color[0].b, 0);
    system.emitRate = Math.round(options.rate * this.particleDensity);
    system.metadata = { baseRate: options.rate };
    system.updateSpeed = 0.012;
    system.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    system.gravity = new Vector3(0, -0.04, 0);
    system.start();
    this.particleSystems.push(system);
  }
}
