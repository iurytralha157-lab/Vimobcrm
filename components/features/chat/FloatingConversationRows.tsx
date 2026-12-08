import { Component, createRef, type ReactNode } from "react";

type Props = {
  children: ReactNode;
  order: readonly string[];
  scopeKey: string;
  visible: boolean;
};

type RowPositions = Map<HTMLElement, number>;

export class FloatingConversationRows extends Component<Props, object, RowPositions | null> {
  private list = createRef<HTMLDivElement>();
  private animations = new Set<Animation>();
  private motionPreference: MediaQueryList | null = null;

  componentDidMount() {
    this.motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.motionPreference.addEventListener("change", this.handleMotionPreference);
  }

  componentWillUnmount() {
    this.motionPreference?.removeEventListener("change", this.handleMotionPreference);
    this.cancelAnimations();
  }

  getSnapshotBeforeUpdate(previous: Props): RowPositions | null {
    const { order, scopeKey, visible } = this.props;
    if (!visible || !previous.visible || previous.scopeKey !== scopeKey || this.motionPreference?.matches
      || !previous.order.some((id, index) => index < order.length && id !== order[index])) return null;

    const list = this.list.current;
    const viewport = this.getViewport();
    if (!list || !viewport) return null;

    const bounds = viewport.getBoundingClientRect();
    if (!bounds.height) return null;
    const positions: RowPositions = new Map();
    for (const row of list.children) {
      if (!(row instanceof HTMLElement) || !row.dataset.conversationId) continue;
      const { top, bottom } = row.getBoundingClientRect();
      if (!this.animations.size && top >= bounds.bottom) break;
      if (top < bounds.bottom && bottom > bounds.top) positions.set(row, top - bounds.top);
    }
    return positions;
  }

  componentDidUpdate(previous: Props, _state: object, positions: RowPositions | null) {
    if (!this.props.visible || previous.scopeKey !== this.props.scopeKey) {
      this.cancelAnimations();
      return;
    }
    if (!positions || this.motionPreference?.matches) return;

    this.cancelAnimations();
    const list = this.list.current;
    const viewport = this.getViewport();
    if (!list || !viewport) return;

    const bounds = viewport.getBoundingClientRect();
    const moves: Array<[HTMLElement, number]> = [];
    for (const [row, previousTop] of positions) {
      if (row.parentElement !== list) continue;
      const offset = previousTop - (row.getBoundingClientRect().top - bounds.top);
      if (Math.abs(offset) >= 1) moves.push([row, offset]);
    }
    const first = list.querySelector<HTMLElement>("[data-conversation-id]");
    if (first && previous.order[0] !== this.props.order[0] && !positions.has(first)) {
      const { top, bottom } = first.getBoundingClientRect();
      if (top < bounds.bottom && bottom > bounds.top) moves.push([first, 12]);
    }

    for (const [row, offset] of moves) {
      if (typeof row.animate !== "function") continue;
      const zIndex = offset > 0 ? 1 : 0;
      const animation = row.animate([
        { transform: `translateY(${offset}px)`, zIndex },
        { transform: "translateY(0)", zIndex },
      ], { duration: 200, easing: "cubic-bezier(.2,.75,.3,1)" });
      this.animations.add(animation);
      const forget = () => { this.animations.delete(animation); };
      void animation.finished.then(forget, forget);
    }
  }

  private getViewport() {
    return this.list.current?.closest<HTMLElement>("[data-radix-scroll-area-viewport]");
  }

  private handleMotionPreference = () => {
    if (this.motionPreference?.matches) this.cancelAnimations();
  };

  private cancelAnimations() {
    for (const animation of this.animations) animation.cancel();
    this.animations.clear();
  }

  render() {
    return (
      <div ref={this.list} className="flex w-full max-w-full flex-col divide-y divide-[var(--app-border)] [&>[data-conversation-id]:not(:hover)]:bg-[var(--app-surface-solid)]">
        {this.props.children}
      </div>
    );
  }
}
