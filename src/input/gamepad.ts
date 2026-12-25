export class GamepadInput {
  connected = false;
  moveX = 0;
  moveY = 0;
  dash = false;
  reset = false;
  private dashHeld = false;
  private resetHeld = false;

  poll(): void {
    let pad: Gamepad | null | undefined;
    try {
      pad = navigator.getGamepads?.().find((candidate) => candidate?.connected);
    } catch {
      // An embedded page may be denied gamepad access by Permissions Policy.
    }
    this.connected = Boolean(pad);
    const buttons = pad?.buttons;
    const dash = !!(buttons?.[0]?.pressed || buttons?.[5]?.pressed || buttons?.[7]?.pressed);
    const reset = !!(buttons?.[3]?.pressed || buttons?.[9]?.pressed);
    this.dash = dash && !this.dashHeld;
    this.reset = reset && !this.resetHeld;
    this.dashHeld = dash;
    this.resetHeld = reset;

    const x = pad?.axes[0] ?? 0;
    const y = pad?.axes[1] ?? 0;
    this.moveX = Number(!!buttons?.[15]?.pressed) - Number(!!buttons?.[14]?.pressed);
    this.moveY = Number(!!buttons?.[13]?.pressed) - Number(!!buttons?.[12]?.pressed);
    if (!this.moveX && !this.moveY && Math.hypot(x, y) > 0.22) {
      this.moveX = x;
      this.moveY = y;
    }
  }
}