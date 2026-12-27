import "./combat.css";
import { FLASK, FOES, SUPPLIES, VEST, moodOf, type FoeKind } from "../sim/balance";
import type { Sim, SimEvent } from "../sim/sim";

const KIND_TIPS: Record<Exclude<FoeKind, "crew">, string> = {
  scuttler: "It crouches before it leaps. Step sideways.",
  swell: "It bursts. Pop it from a distance, near its friends.",
  hatchman: "Bullets bounce off the hatch. Strike it, shoot the shins, or use fire.",
  angler: "Its lamp flares before it spits. Take cover or move.",
  bosun: "His pipe makes the crew run. Shoot his head to stop the call.",
  boss: "Dodge his charge near a wall. The stun leaves him open.",
};

/** Boss health, first sightings, warnings and carried supplies, layered over the main HUD. */
export class CombatHud {
  private readonly el = {} as Record<"boss" | "bar" | "meet" | "warn" | "kit", HTMLElement>;
  private meetT = 0;
  private warnT = 0;
  private kit = "";

  constructor(root: HTMLElement) {
    const box = document.createElement("div");
    box.id = "combat";
    box.innerHTML = `<div data-c="boss"><b>${FOES.boss.name}</b><i><u data-c="bar"></u></i></div><div data-c="meet" role="status"></div><div data-c="warn"></div><div data-c="kit"></div>`;
    root.append(box);
    for (const e of box.querySelectorAll<HTMLElement>("[data-c]")) this.el[e.dataset.c as keyof typeof this.el] = e;
  }

  private warn(text: string, time = 1.4): void {
    this.el.warn.textContent = text;
    this.warnT = time;
  }

  handle(e: SimEvent): void {
    switch (e.type) {
      case "meet":
        if (e.kind === "crew") break;
        this.el.meet.innerHTML = `<b>${FOES[e.kind].name}</b>${KIND_TIPS[e.kind]}`;
        this.meetT = 7;
        break;
      case "tide": { const m = moodOf(e.tide); if (m === "surge") this.warn("Spring tide: they come in waves", 4); if (m === "swarm") this.warn("Scuttlers in numbers", 4); break; }
      case "warn":
        if (e.move === "whistle") this.warn("The Bosun is piping", 1.9);
        if (e.move === "wind") this.warn("Charge", 1);
        if (e.move === "call") this.warn("He calls the crew", 1.8);
        break;
      case "interrupt": this.warn("Call stopped"); break;
      case "blocked": if (e.broke) this.warn("Hatch broken"); break;
      case "supply": this.warn(`${SUPPLIES[e.supply].name} ready`); break;
    }
  }

  update(dt: number, sim: Sim): void {
    const b = sim.boss, p = sim.player;
    this.meetT -= dt;
    this.warnT -= dt;
    this.el.boss.classList.toggle("on", !!b);
    this.el.boss.classList.toggle("open", b?.move === "dazed");
    if (b) this.el.bar.style.transform = `scaleX(${Math.max(0, b.hp / b.maxHp).toFixed(3)})`;
    this.el.meet.classList.toggle("on", this.meetT > 0);
    this.el.warn.classList.toggle("on", this.warnT > 0);
    const kit = `<span title="Fire flasks">${"<i></i>".repeat(p.flasks)}${"<i class=\"gone\"></i>".repeat(FLASK.limit - p.flasks)}</span>${p.vest > 0 ? `<em><u style="width:${Math.ceil((p.vest / VEST) * 100)}%"></u></em>` : ""}`;
    if (kit !== this.kit) this.el.kit.innerHTML = this.kit = kit;
  }

  reset(): void { this.meetT = this.warnT = 0; }
}
