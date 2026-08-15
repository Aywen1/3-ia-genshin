export interface MovementIntent {
  forward: number;
  right: number;
  sprint: boolean;
  walk: boolean;
  jumpPressed: boolean;
  dropPressed: boolean;
  attackPressed: boolean;
  attackHeld: boolean;
  attackReleased: boolean;
  skillPressed: boolean;
  burstPressed: boolean;
  targetPressed: boolean;
  interactPressed: boolean;
  questAbilityPressed: boolean;
}

export class InputController {
  private readonly down = new Set<string>();
  private jumpQueued = false;
  private dropQueued = false;
  private attackQueued = false;
  private attackReleasedQueued = false;
  private skillQueued = false;
  private burstQueued = false;
  private targetQueued = false;
  private interactQueued = false;
  private questAbilityQueued = false;

  public constructor(private readonly target: Window = window) {
    target.addEventListener("keydown", this.onKeyDown, { passive: false });
    target.addEventListener("keyup", this.onKeyUp);
    target.addEventListener("mousedown", this.onMouseDown, { passive: false });
    target.addEventListener("mouseup", this.onMouseUp, { passive: false });
    target.addEventListener("blur", this.onBlur);
  }

  public sample(): MovementIntent {
    const intent: MovementIntent = {
      forward: Number(this.isDown("KeyZ", "KeyW")) - Number(this.isDown("KeyS")),
      right: Number(this.isDown("KeyD")) - Number(this.isDown("KeyQ", "KeyA")),
      sprint: this.down.has("ShiftLeft") || this.down.has("ShiftRight"),
      walk: this.down.has("ControlLeft") || this.down.has("ControlRight"),
      jumpPressed: this.jumpQueued,
      dropPressed: this.dropQueued,
      attackPressed: this.attackQueued,
      attackHeld: this.down.has("Mouse0"),
      attackReleased: this.attackReleasedQueued,
      skillPressed: this.skillQueued,
      burstPressed: this.burstQueued,
      targetPressed: this.targetQueued,
      interactPressed: this.interactQueued,
      questAbilityPressed: this.questAbilityQueued
    };
    this.jumpQueued = false;
    this.dropQueued = false;
    this.attackQueued = false;
    this.attackReleasedQueued = false;
    this.skillQueued = false;
    this.burstQueued = false;
    this.targetQueued = false;
    this.interactQueued = false;
    this.questAbilityQueued = false;
    return intent;
  }

  public dispose(): void {
    this.target.removeEventListener("keydown", this.onKeyDown);
    this.target.removeEventListener("keyup", this.onKeyUp);
    this.target.removeEventListener("mousedown", this.onMouseDown);
    this.target.removeEventListener("mouseup", this.onMouseUp);
    this.target.removeEventListener("blur", this.onBlur);
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (
      [
        "KeyZ",
        "KeyQ",
        "KeyS",
        "KeyD",
        "KeyW",
        "KeyA",
        "ShiftLeft",
        "ShiftRight",
        "ControlLeft",
        "ControlRight",
        "Space",
        "KeyE",
        "KeyR",
        "KeyX",
        "KeyF",
        "KeyC",
        "Tab"
      ].includes(event.code)
    ) {
      event.preventDefault();
    }
    if (event.code === "Space" && !event.repeat) this.jumpQueued = true;
    if (event.code === "KeyX" && !event.repeat) this.dropQueued = true;
    if (event.code === "KeyE" && !event.repeat) this.skillQueued = true;
    if (event.code === "KeyR" && !event.repeat) this.burstQueued = true;
    if (event.code === "Tab" && !event.repeat) this.targetQueued = true;
    if (event.code === "KeyF" && !event.repeat) this.interactQueued = true;
    if (event.code === "KeyC" && !event.repeat) this.questAbilityQueued = true;
    this.down.add(event.code);
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.down.delete(event.code);
  };

  private readonly onMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0 || !this.target.document.pointerLockElement) return;
    event.preventDefault();
    if (!this.down.has("Mouse0")) this.attackQueued = true;
    this.down.add("Mouse0");
  };

  private readonly onMouseUp = (event: MouseEvent): void => {
    if (event.button !== 0) return;
    const wasAttacking = this.down.delete("Mouse0");
    if (!wasAttacking) return;
    event.preventDefault();
    this.attackReleasedQueued = true;
  };

  private readonly onBlur = (): void => {
    this.down.clear();
    this.jumpQueued = false;
    this.dropQueued = false;
    this.attackQueued = false;
    this.attackReleasedQueued = false;
    this.skillQueued = false;
    this.burstQueued = false;
    this.targetQueued = false;
    this.interactQueued = false;
    this.questAbilityQueued = false;
  };

  private isDown(...codes: string[]): boolean {
    return codes.some((code) => this.down.has(code));
  }
}
