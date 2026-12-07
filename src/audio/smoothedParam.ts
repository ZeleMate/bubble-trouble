/**
 * AudioParam wrapper for linear ramps that can be interrupted without a click.
 *
 * A new ramp has to start from the gain that is audible right now, not from the
 * previous ramp's target. `AudioParam.value` does not report the automated value
 * in every browser, so the position inside the running ramp is computed here.
 */
export class SmoothedParam {
  private fromValue: number;
  private toValue: number;
  private startSec = 0;
  private endSec = 0;

  constructor(
    private readonly param: AudioParam,
    initialValue: number,
    nowSec: number,
  ) {
    this.fromValue = initialValue;
    this.toValue = initialValue;
    param.setValueAtTime(initialValue, nowSec);
  }

  /** Value of the ramp at `nowSec`. */
  valueAt(nowSec: number): number {
    if (nowSec >= this.endSec) {
      return this.toValue;
    }
    const progress = Math.max(
      0,
      (nowSec - this.startSec) / (this.endSec - this.startSec),
    );
    return this.fromValue + (this.toValue - this.fromValue) * progress;
  }

  /** Ramp linearly from the current value to `target`, replacing any running ramp. */
  rampTo(target: number, nowSec: number, durationSec: number): void {
    const current = this.valueAt(nowSec);
    const maybeCancel = (
      this.param as { readonly cancelScheduledValues?: (t: number) => void }
    ).cancelScheduledValues;
    if (typeof maybeCancel === "function") {
      maybeCancel.call(this.param, nowSec);
    }
    if (durationSec > 0) {
      this.param.setValueAtTime(current, nowSec);
      this.param.linearRampToValueAtTime(target, nowSec + durationSec);
    } else {
      this.param.setValueAtTime(target, nowSec);
    }
    this.fromValue = current;
    this.toValue = target;
    this.startSec = nowSec;
    this.endSec = nowSec + Math.max(0, durationSec);
  }
}
