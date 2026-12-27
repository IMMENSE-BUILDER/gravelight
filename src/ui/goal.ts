import type { Sim } from "../sim/sim";
import { areaAt } from "../sim/map";

/** Current objective: what to do, how far along it is, and which way to go. */
export class GoalPanel {
  private readonly root = document.createElement("div");
  private readonly last = new Map<string, string>();
  private readonly part: Record<"title" | "detail" | "bar" | "arrow" | "far", HTMLElement>;

  constructor(host: HTMLElement) {
    this.root.id = "goal";
    this.root.innerHTML = `<b data-g="title"></b><span data-g="detail"></span><i data-g="bar"><u></u></i><em><s data-g="arrow"></s><span data-g="far"></span></em>`;
    host.append(this.root);
    const get = (k: string) => this.root.querySelector<HTMLElement>(`[data-g=${k}]`)!;
    this.part = { title: get("title"), detail: get("detail"), bar: get("bar"), arrow: get("arrow"), far: get("far") };
  }

  private changed(k: string, v: string): boolean {
    if (this.last.get(k) === v) return false;
    this.last.set(k, v);
    return true;
  }

  update(sim: Sim): void {
    const g = sim.objectives.info(), p = sim.player, { title, detail, bar, arrow, far } = this.part;
    if (this.changed("title", g.title)) title.textContent = g.title;
    if (this.changed("detail", g.detail)) detail.textContent = g.detail;
    const done = g.progress === null ? "" : `${Math.round(g.progress * 200) / 2}%`;
    if (this.changed("bar", done)) {
      bar.hidden = !done;
      (bar.firstElementChild as HTMLElement).style.width = done;
    }
    const m = g.marker, d = m ? Math.hypot(m.x - p.x, m.z - p.z) : 0, show = !!m && d > 3;
    if (this.changed("on", String(show))) far.parentElement!.hidden = !show;
    if (!m || !show) return;
    if (this.changed("far", `${Math.round(d)} m, ${areaAt(sim.map, m.x, m.z)?.name ?? ""}`)) far.textContent = this.last.get("far")!;
    const turn = Math.round(((p.yaw - Math.atan2(-(m.x - p.x), -(m.z - p.z))) * 180) / Math.PI);
    if (this.changed("turn", String(turn))) arrow.style.transform = `rotate(${turn}deg)`;
  }
}
