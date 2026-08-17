import "./styles.css";

const STAGE_W = 1280;
const STAGE_H = 720;
const TILE = 32;
const GRID_COLS = 36;
const GRID_ROWS = 18;
const ORIGIN_X = 64;
const ORIGIN_Y = 80;
const MAZE_W = GRID_COLS * TILE;
const MAZE_H = GRID_ROWS * TILE;
const HUD_TOP = 80;
const HUD_BOTTOM = 64;
const TICK_RATE = 120;
const DT = 1 / TICK_RATE;
const FORAGER_SPEED = 128;
const WANDER_SPEED = 116;
const GLOAMFIN_CHASE_MAX = 134;
const GLOAMFIN_CHASE_MIN = 115;
const DRIFTER_SPEED = 64;
const INK_COOLDOWN = 8;
const SONAR_COOLDOWN = 1.5;
const INK_DURATION = 3;
const INK_RADIUS = 80;
const FLARE_RADIUS = 192;
const FLARE_COOLDOWN = 7;
const FLARE_CHARGE = 0.5;
const FLARE_BLOOM = 1;
const FLARE_FADE = 0.3;
const ALERT_DURATION = 0.5;
const SONAR_MARK_DURATION = 1.5;
const SONAR_SPEED_TILES = 18;
const DRIFTER_SPAWN = 25;

const COLORS = {
  fog: "#03060c",
  floor: "#0a1422",
  wall: "#16293d",
  rim: "#24506b",
  forager: "#46f0e0",
  plankton: "#b8f5c8",
  sonar: "#5ef2ff",
  amber: "#ffd166",
  gloam: "#c46bff",
  flare: "#ff7a59",
  ink: "#0b0a1f",
  text: "#e6edf3",
  secondary: "#8a94a6",
};

type Screen =
  | "title"
  | "howto"
  | "countdown"
  | "playing"
  | "paused"
  | "cleared"
  | "gameover";
type Dir = "up" | "down" | "left" | "right";
type PredatorKind = "lanternjaw" | "gloamfin" | "flarefish";
type PredatorState = "den" | "wander" | "chase" | "search";
type Visibility = "u" | "r" | "l";
type PulseTint = "cyan" | "violet" | "orange";
type TileKind = "#" | "." | "g" | "d";

interface Mover {
  x: number;
  y: number;
  dir: Dir;
  moving: boolean;
  desiredDir?: Dir | null;
}

interface Forager extends Mover {
  tx: number;
  ty: number;
}

interface Drifter extends Mover {
  id: number;
  tx: number;
  ty: number;
}

interface Predator extends Mover {
  id: number;
  kind: PredatorKind;
  tx: number;
  ty: number;
  state: PredatorState;
  speed: number;
  fixTx: number | null;
  fixTy: number | null;
  releaseAt: number;
  heldInDen: boolean;
  linger: number;
  searchTimer: number;
  nextPingAt: number;
  minNextPingAt: number;
  hearingLock: boolean;
  chaseRamp: number;
  alertUntil: number;
  markedUntil: number;
  flareTimer: number;
  flareCharge: number;
  flareBloom: number;
  flareFade: number;
  flareRadius: number;
}

interface Pulse {
  id: number;
  source: "forager" | "gloamfin";
  tint: PulseTint;
  ox: number;
  oy: number;
  front: number;
  range: number;
  distances: number[][];
  waveDirs: Dir[][];
  foragerTriggered?: boolean;
  predatorTriggered: Set<number>;
}

interface InkCloud {
  x: number;
  y: number;
  radius: number;
  remaining: number;
}

interface Assets {
  forager: HTMLImageElement[];
  lanternjaw: HTMLImageElement[];
  gloamfin: HTMLImageElement[];
  flarefish: HTMLImageElement[];
  drifter: HTMLImageElement[];
  flareBloom: HTMLImageElement[];
  trench: HTMLImageElement[];
}

class RNG {
  private state: number;
  constructor(seed: number) {
    this.state = seed >>> 0 || 1;
  }
  next(): number {
    this.state = (1664525 * this.state + 1013904223) >>> 0;
    return this.state / 0x100000000;
  }
  int(max: number): number {
    return Math.floor(this.next() * max);
  }
  pick<T>(items: T[]): T {
    return items[this.int(items.length)];
  }
}

const MAZE_ROWS = [
  "####################################",
  "#...#.......#..........#.......#...#",
  "#.#.#.#.###.#.#.#..#.#.#.###.#.#.#.#",
  "#.......#.....#......#.....#.......#",
  "###.#.#.#.###.#.####.#.###.#.#.#.###",
  "#.....#...#...#......#...#...#.....#",
  "#.###.###.#.#.###..###.#.#.###.###.#",
  "#...#.......#.##.g.###.#.......#...#",
  "#.#.#.###.###.##dddd##.###.###.#.#.#",
  "#.........#...##dddd##...#.........#",
  "#.#.#####.#.#.###..###.#.#.#####.#.#",
  "#.....#.....#.#......#.#.....#.....#",
  "..###.#.#.#.#.#.####.#.#.#.#.#.###..",
  "#.........#...#......#...#.........#",
  "#.#.#.#.#########..#########.#.#.#.#",
  "#...#..........................#...#",
  "#.###.#####.###.########.###.#####.#",
  "####################################",
] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function isOpposite(a: Dir, b: Dir): boolean {
  return (
    (a === "up" && b === "down") ||
    (a === "down" && b === "up") ||
    (a === "left" && b === "right") ||
    (a === "right" && b === "left")
  );
}

function dirVector(dir: Dir): [number, number] {
  if (dir === "up") return [0, -1];
  if (dir === "down") return [0, 1];
  if (dir === "left") return [-1, 0];
  return [1, 0];
}

function centerX(tx: number): number {
  return ORIGIN_X + tx * TILE + TILE / 2;
}

function centerY(ty: number): number {
  return ORIGIN_Y + ty * TILE + TILE / 2;
}

function tileFromPoint(x: number, y: number): [number, number] {
  return [
    clamp(Math.round((x - (ORIGIN_X + TILE / 2)) / TILE), 0, GRID_COLS - 1),
    clamp(Math.round((y - (ORIGIN_Y + TILE / 2)) / TILE), 0, GRID_ROWS - 1),
  ];
}

function distance(aX: number, aY: number, bX: number, bY: number): number {
  return Math.hypot(aX - bX, aY - bY);
}

function alpha(hex: string, amount: number): string {
  const normalized = clamp(amount, 0, 1);
  const value = Math.round(normalized * 255)
    .toString(16)
    .padStart(2, "0");
  return `${hex}${value}`;
}

function lineOfSight(
  tiles: TileKind[][],
  ax: number,
  ay: number,
  bx: number,
  by: number,
  allowWallTarget = false,
): boolean {
  const steps = Math.max(1, Math.ceil(distance(ax, ay, bx, by) / 8));
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const px = lerp(ax, bx, t);
    const py = lerp(ay, by, t);
    const tx = Math.floor((px - ORIGIN_X) / TILE);
    const ty = Math.floor((py - ORIGIN_Y) / TILE);
    if (tx < 0 || ty < 0 || tx >= GRID_COLS || ty >= GRID_ROWS) continue;
    const cell = tiles[ty][tx];
    const atTarget = i === steps;
    if (cell === "#") {
      if (allowWallTarget && atTarget) return true;
      return false;
    }
  }
  return true;
}

class Maze {
  readonly rows = GRID_ROWS;
  readonly cols = GRID_COLS;
  readonly tile = TILE;
  readonly originX = ORIGIN_X;
  readonly originY = ORIGIN_Y;
  readonly wrapRow = 12;
  readonly start = { tx: 18, ty: 15 };
  readonly gate = { tx: 17, ty: 7 };
  readonly denTiles = new Set<string>();
  readonly tiles: TileKind[][];
  readonly corridorTiles: Array<{ tx: number; ty: number }> = [];
  readonly neighbors: Array<Array<Array<[number, number]>>> = [];
  readonly wallFrames: number[][] = [];

  constructor() {
    this.tiles = MAZE_ROWS.map((row) => row.split("") as TileKind[]);
    for (let ty = 0; ty < GRID_ROWS; ty += 1) {
      this.neighbors[ty] = [];
      this.wallFrames[ty] = [];
      for (let tx = 0; tx < GRID_COLS; tx += 1) {
        const tile = this.tiles[ty][tx];
        this.neighbors[ty][tx] = this.computeNeighbors(tx, ty);
        this.wallFrames[ty][tx] = this.computeWallFrame(tx, ty);
        if (tile === "d") this.denTiles.add(`${tx},${ty}`);
        if (tile === ".") this.corridorTiles.push({ tx, ty });
      }
    }
  }

  key(tx: number, ty: number): string {
    return `${tx},${ty}`;
  }

  center(tx: number, ty: number): [number, number] {
    return [centerX(tx), centerY(ty)];
  }

  tileAt(tx: number, ty: number): TileKind {
    if (ty < 0 || ty >= GRID_ROWS) return "#";
    if (tx < 0) tx = this.wrapRow === ty ? GRID_COLS - 1 : tx;
    if (tx >= GRID_COLS) tx = this.wrapRow === ty ? 0 : tx;
    if (tx < 0 || tx >= GRID_COLS) return "#";
    return this.tiles[ty][tx];
  }

  isWall(tx: number, ty: number): boolean {
    return this.tileAt(tx, ty) === "#";
  }

  isForagerOpen(tx: number, ty: number): boolean {
    return this.tileAt(tx, ty) === ".";
  }

  isPredatorOpen(tx: number, ty: number): boolean {
    const tile = this.tileAt(tx, ty);
    return tile === "." || tile === "g" || tile === "d";
  }

  isOpenish(tx: number, ty: number): boolean {
    return this.isPredatorOpen(tx, ty);
  }

  nextTile(tx: number, ty: number, dir: Dir): [number, number] {
    const [dx, dy] = dirVector(dir);
    let nx = tx + dx;
    const ny = ty + dy;
    if (ny === this.wrapRow && nx < 0) nx = GRID_COLS - 1;
    if (ny === this.wrapRow && nx >= GRID_COLS) nx = 0;
    return [nx, ny];
  }

  getChoices(tx: number, ty: number, predator = false): Dir[] {
    const result: Dir[] = [];
    const dirs: Dir[] = ["up", "down", "left", "right"];
    for (const dir of dirs) {
      const [nx, ny] = this.nextTile(tx, ty, dir);
      if (predator ? this.isPredatorOpen(nx, ny) : this.isForagerOpen(nx, ny)) {
        result.push(dir);
      }
    }
    return result;
  }

  bfs(
    sourceTx: number,
    sourceTy: number,
    maxRange = Infinity,
    predator = false,
  ): { dist: number[][]; dirs: Dir[][] } {
    const dist = Array.from({ length: GRID_ROWS }, () =>
      Array(GRID_COLS).fill(Infinity),
    );
    const dirs = Array.from({ length: GRID_ROWS }, () =>
      Array<Dir>(GRID_COLS).fill("up"),
    );
    const queue: Array<[number, number]> = [[sourceTx, sourceTy]];
    dist[sourceTy][sourceTx] = 0;
    while (queue.length) {
      const [tx, ty] = queue.shift()!;
      const base = dist[ty][tx];
      if (base >= maxRange) continue;
      const options = this.getChoices(tx, ty, predator);
      for (const dir of options) {
        const [nx, ny] = this.nextTile(tx, ty, dir);
        if (ny < 0 || ny >= GRID_ROWS || nx < 0 || nx >= GRID_COLS) continue;
        if (dist[ny][nx] <= base + 1) continue;
        dist[ny][nx] = base + 1;
        dirs[ny][nx] = dir;
        queue.push([nx, ny]);
      }
    }
    return { dist, dirs };
  }

  private computeNeighbors(tx: number, ty: number): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    const dirs: Dir[] = ["up", "down", "left", "right"];
    for (const dir of dirs) {
      const [nx, ny] = this.nextTile(tx, ty, dir);
      if (this.isOpenish(nx, ny)) out.push([nx, ny]);
    }
    return out;
  }

  private computeWallFrame(tx: number, ty: number): number {
    if (this.tiles[ty][tx] !== "#") return 16;
    let frame = 0;
    if (this.tileAt(tx, ty - 1) === "#") frame |= 1;
    if (this.tileAt(tx + 1, ty) === "#") frame |= 2;
    if (this.tileAt(tx, ty + 1) === "#") frame |= 4;
    if (this.tileAt(tx - 1, ty) === "#") frame |= 8;
    return frame;
  }
}

class AudioManager {
  private context: AudioContext | null = null;
  private enabled = false;

  unlock(): void {
    if (this.enabled) return;
    const Ctor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.context = new Ctor();
    this.enabled = true;
    void this.context.resume();
  }

  play(type: "plankton" | "sonar" | "ink" | "ping" | "flare" | "caught" | "descend", muted: boolean): void {
    if (muted) return;
    if (!this.context) return;
    const now = this.context.currentTime;
    const osc = this.context.createOscillator();
    const gain = this.context.createGain();
    osc.connect(gain);
    gain.connect(this.context.destination);
    const envelope = (a: number, b: number, c: number, d: number) => {
      gain.gain.setValueAtTime(a, now);
      gain.gain.linearRampToValueAtTime(b, now + c);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + d);
    };
    switch (type) {
      case "plankton":
        osc.type = "triangle";
        osc.frequency.setValueAtTime(620, now);
        osc.frequency.linearRampToValueAtTime(930, now + 0.12);
        envelope(0.0001, 0.05, 0.01, 0.16);
        osc.start(now);
        osc.stop(now + 0.18);
        break;
      case "sonar":
        osc.type = "sine";
        osc.frequency.setValueAtTime(240, now);
        osc.frequency.linearRampToValueAtTime(480, now + 0.28);
        envelope(0.0001, 0.08, 0.02, 0.34);
        osc.start(now);
        osc.stop(now + 0.36);
        break;
      case "ink":
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(160, now);
        osc.frequency.linearRampToValueAtTime(110, now + 0.18);
        envelope(0.0001, 0.05, 0.01, 0.22);
        osc.start(now);
        osc.stop(now + 0.24);
        break;
      case "ping":
        osc.type = "sine";
        osc.frequency.setValueAtTime(300, now);
        osc.frequency.linearRampToValueAtTime(560, now + 0.2);
        envelope(0.0001, 0.05, 0.02, 0.24);
        osc.start(now);
        osc.stop(now + 0.26);
        break;
      case "flare":
        osc.type = "triangle";
        osc.frequency.setValueAtTime(200, now);
        osc.frequency.linearRampToValueAtTime(720, now + 0.5);
        envelope(0.0001, 0.09, 0.03, 0.6);
        osc.start(now);
        osc.stop(now + 0.65);
        break;
      case "caught":
        osc.type = "square";
        osc.frequency.setValueAtTime(180, now);
        osc.frequency.linearRampToValueAtTime(70, now + 0.55);
        envelope(0.0001, 0.1, 0.01, 0.6);
        osc.start(now);
        osc.stop(now + 0.62);
        break;
      case "descend":
        osc.type = "triangle";
        osc.frequency.setValueAtTime(320, now);
        osc.frequency.linearRampToValueAtTime(480, now + 0.12);
        osc.frequency.linearRampToValueAtTime(640, now + 0.24);
        envelope(0.0001, 0.07, 0.02, 0.38);
        osc.start(now);
        osc.stop(now + 0.42);
        break;
    }
  }
}

class GameCore {
  readonly version = 1;
  readonly maze = new Maze();
  rng = new RNG(1);
  screen: Screen = "title";
  titleIndex = 0;
  pauseIndex = 0;
  gameOverIndex = 0;
  score = 0;
  lives = 3;
  depth = 1;
  muted = false;
  simTime = 0;
  autoStep = true;
  creatureAIEnabled = true;
  brightness = 0;
  brightnessHold = 0;
  sonarCooldown = 0;
  inkCooldown = 0;
  countdown = 0;
  clearedTimer = 0;
  debugOverlay = false;
  finalDepthReached = 1;
  pulseId = 1;
  creatureId = 1;
  plankton = Array.from({ length: GRID_ROWS }, () => Array(GRID_COLS).fill(false));
  revealed = Array.from({ length: GRID_ROWS }, () => Array<boolean>(GRID_COLS).fill(false));
  pulseLitUntil = Array.from({ length: GRID_ROWS }, () => Array<number>(GRID_COLS).fill(0));
  planktonRemaining = 0;
  forager: Forager = {
    x: centerX(this.maze.start.tx),
    y: centerY(this.maze.start.ty),
    tx: this.maze.start.tx,
    ty: this.maze.start.ty,
    dir: "left",
    desiredDir: "left",
    moving: false,
  };
  drifters: Drifter[] = [];
  predators: Predator[] = [];
  pulses: Pulse[] = [];
  inkClouds: InkCloud[] = [];
  readonly heldKeys = new Set<string>();
  readonly justPressed = new Set<string>();
  readonly audio: AudioManager;

  constructor(audio: AudioManager) {
    this.audio = audio;
    this.resetBoard(true);
  }

  reset(seed = 1): void {
    this.rng = new RNG(seed);
    this.autoStep = false;
    this.screen = "title";
    this.titleIndex = 0;
    this.pauseIndex = 0;
    this.gameOverIndex = 0;
    this.score = 0;
    this.lives = 3;
    this.depth = 1;
    this.finalDepthReached = 1;
    this.simTime = 0;
    this.muted = false;
    this.creatureAIEnabled = true;
    this.brightness = 0;
    this.brightnessHold = 0;
    this.sonarCooldown = 0;
    this.inkCooldown = 0;
    this.debugOverlay = false;
    this.resetBoard(true);
  }

  resetBoard(fullReset: boolean): void {
    if (fullReset) {
      this.revealed = Array.from({ length: GRID_ROWS }, () =>
        Array<boolean>(GRID_COLS).fill(false),
      );
      this.plankton = Array.from({ length: GRID_ROWS }, () => Array(GRID_COLS).fill(false));
      this.planktonRemaining = 0;
      for (let ty = 0; ty < GRID_ROWS; ty += 1) {
        for (let tx = 0; tx < GRID_COLS; tx += 1) {
          if (this.maze.tileAt(tx, ty) === "." && !(ty === this.maze.wrapRow && (tx === 0 || tx === GRID_COLS - 1))) {
            this.plankton[ty][tx] = true;
            this.planktonRemaining += 1;
          }
        }
      }
    }
    this.brightness = 0;
    this.brightnessHold = 0;
    this.sonarCooldown = 0;
    this.inkCooldown = 0;
    this.pulses = [];
    this.inkClouds = [];
    this.pulseLitUntil = Array.from({ length: GRID_ROWS }, () =>
      Array<number>(GRID_COLS).fill(0),
    );
    this.drifters = [];
    this.resetForager();
    this.buildPredators();
    this.countdown = 2.4;
  }

  startNewRun(): void {
    this.score = 0;
    this.lives = 3;
    this.depth = 1;
    this.finalDepthReached = 1;
    this.resetBoard(true);
    this.screen = "countdown";
  }

  startDive(): void {
    if (this.screen === "title" || this.screen === "howto" || this.screen === "gameover") {
      this.startNewRun();
    }
  }

  beginPlay(): void {
    if (this.screen === "countdown") {
      this.countdown = 0;
      this.screen = "playing";
    }
  }

  setDepth(depth: number): void {
    this.depth = Math.max(1, Math.floor(depth));
    this.finalDepthReached = Math.max(this.finalDepthReached, this.depth);
    this.resetBoard(true);
    if (this.screen !== "title" && this.screen !== "howto" && this.screen !== "gameover") {
      this.screen = "countdown";
    }
  }

  setForagerState(state: { tx?: number; ty?: number; dir?: Dir }): void {
    if (typeof state.tx === "number" && typeof state.ty === "number" && this.maze.isForagerOpen(state.tx, state.ty)) {
      this.forager.x = centerX(state.tx);
      this.forager.y = centerY(state.ty);
      this.forager.tx = state.tx;
      this.forager.ty = state.ty;
      this.forager.moving = false;
    }
    if (state.dir) {
      this.forager.dir = state.dir;
      this.forager.desiredDir = state.dir;
    }
  }

  setBrightness(value: number): void {
    this.brightness = clamp(value, 0, 1);
    this.brightnessHold = 1;
  }

  setPredatorState(
    kind: PredatorKind,
    state: { tx?: number; ty?: number; dir?: Dir; mode?: PredatorState },
  ): void {
    const predator = this.predators.find((entry) => entry.kind === kind);
    if (!predator) return;
    if (typeof state.tx === "number" && typeof state.ty === "number" && this.maze.isPredatorOpen(state.tx, state.ty)) {
      predator.x = centerX(state.tx);
      predator.y = centerY(state.ty);
      predator.tx = state.tx;
      predator.ty = state.ty;
    }
    if (state.dir) predator.dir = state.dir;
    if (state.mode) {
      predator.state = state.mode;
      predator.heldInDen = state.mode === "den";
      if (state.mode === "chase") {
        predator.fixTx = this.forager.tx;
        predator.fixTy = this.forager.ty;
      }
    }
  }

  spawnDrifter(state: { tx?: number; ty?: number } = {}): void {
    if (this.drifters.length >= 2) return;
    const tx = typeof state.tx === "number" ? state.tx : this.maze.gate.tx;
    const ty = typeof state.ty === "number" ? state.ty : this.maze.gate.ty;
    if (!this.maze.isPredatorOpen(tx, ty)) return;
    this.drifters.push({
      id: this.creatureId++,
      x: centerX(tx),
      y: centerY(ty),
      tx,
      ty,
      dir: "left",
      moving: true,
      desiredDir: "left",
    });
  }

  setCreatureAI(enabled: boolean): void {
    this.creatureAIEnabled = enabled;
  }

  poseLastPlankton(): void {
    for (let ty = 0; ty < GRID_ROWS; ty += 1) {
      for (let tx = 0; tx < GRID_COLS; tx += 1) {
        this.plankton[ty][tx] = false;
      }
    }
    const options = this.maze.getChoices(this.forager.tx, this.forager.ty).map((dir) =>
      this.maze.nextTile(this.forager.tx, this.forager.ty, dir),
    );
    const [tx, ty] = options[0] ?? [this.forager.tx, this.forager.ty];
    this.plankton[ty][tx] = true;
    this.planktonRemaining = 1;
  }

  clearCooldowns(): void {
    this.sonarCooldown = 0;
    this.inkCooldown = 0;
  }

  keyDown(code: string): void {
    const alreadyHeld = this.heldKeys.has(code);
    this.heldKeys.add(code);
    if (!alreadyHeld) this.justPressed.add(code);
    if (code === "Backquote" && !alreadyHeld) {
      this.debugOverlay = !this.debugOverlay;
    }
    if (code === "KeyM" && !alreadyHeld) {
      this.muted = !this.muted;
    }
    this.routeImmediateInput(code, alreadyHeld);
  }

  keyUp(code: string): void {
    this.heldKeys.delete(code);
  }

  press(code: string): void {
    this.keyDown(code);
    this.keyUp(code);
  }

  step(ticks: number): void {
    if (!Number.isInteger(ticks) || ticks < 0) {
      throw new Error("step(ticks) requires a non-negative integer");
    }
    this.autoStep = false;
    for (let i = 0; i < ticks; i += 1) this.tick();
  }

  setAutoStep(enabled: boolean): void {
    this.autoStep = enabled;
  }

  tick(): void {
    if (!["countdown", "playing", "cleared"].includes(this.screen)) {
      this.justPressed.clear();
      return;
    }
    this.simTime += DT;
    if (this.screen === "countdown") {
      this.countdown = Math.max(0, this.countdown - DT);
      if (this.countdown <= 0) this.screen = "playing";
    } else if (this.screen === "cleared") {
      this.clearedTimer -= DT;
      if (this.clearedTimer <= 0) {
        this.depth += 1;
        this.finalDepthReached = Math.max(this.finalDepthReached, this.depth);
        this.resetBoard(true);
        this.screen = "countdown";
      }
    } else if (this.screen === "playing") {
      this.updateCooldowns();
      this.updateBrightness();
      this.updateForager();
      this.updatePulses();
      this.updateInk();
      this.spawnDriftersIfNeeded();
      this.updateDrifters();
      this.updatePredators();
      this.consumePlankton();
      this.checkDrifterEat();
      this.checkHits();
    }
    this.justPressed.clear();
  }

  private routeImmediateInput(code: string, alreadyHeld: boolean): void {
    if (alreadyHeld) return;
    if (this.screen === "title") {
      if (code === "ArrowUp" || code === "KeyW") this.titleIndex = (this.titleIndex + 1) % 2;
      if (code === "ArrowDown" || code === "KeyS") this.titleIndex = (this.titleIndex + 1) % 2;
      if (code === "Enter" || code === "Space") {
        if (this.titleIndex === 0) this.startNewRun();
        else this.screen = "howto";
      }
      return;
    }
    if (this.screen === "howto") {
      if (code === "Escape" || code === "Enter" || code === "Space") this.screen = "title";
      return;
    }
    if (this.screen === "paused") {
      if (code === "ArrowUp" || code === "KeyW") this.pauseIndex = (this.pauseIndex + 2) % 3;
      if (code === "ArrowDown" || code === "KeyS") this.pauseIndex = (this.pauseIndex + 1) % 3;
      if (code === "Escape") {
        this.screen = "playing";
      } else if (code === "Enter" || code === "Space") {
        if (this.pauseIndex === 0) this.screen = "playing";
        if (this.pauseIndex === 1) this.startNewRun();
        if (this.pauseIndex === 2) this.screen = "title";
      }
      return;
    }
    if (this.screen === "gameover") {
      if (code === "ArrowUp" || code === "KeyW") this.gameOverIndex = (this.gameOverIndex + 1) % 2;
      if (code === "ArrowDown" || code === "KeyS") this.gameOverIndex = (this.gameOverIndex + 1) % 2;
      if (code === "Enter" || code === "Space") {
        if (this.gameOverIndex === 0) this.startNewRun();
        else this.screen = "title";
      }
      return;
    }
    if (this.screen === "countdown" || this.screen === "playing") {
      this.audio.unlock();
      if (code === "Escape" || code === "KeyP") {
        this.pauseIndex = 0;
        this.screen = "paused";
        return;
      }
      if (this.screen === "playing") {
        if (code === "Space") this.fireSonar();
        if (code === "ShiftLeft" || code === "ShiftRight") this.dropInk();
      }
    }
  }

  private updateCooldowns(): void {
    this.sonarCooldown = Math.max(0, this.sonarCooldown - DT);
    this.inkCooldown = Math.max(0, this.inkCooldown - DT);
  }

  private updateBrightness(): void {
    if (this.brightnessHold > 0) {
      this.brightnessHold = Math.max(0, this.brightnessHold - DT);
      return;
    }
    this.brightness *= Math.pow(0.5, DT / 0.9);
    if (this.brightness < 0.001) this.brightness = 0;
  }

  private resetForager(): void {
    this.forager = {
      x: centerX(this.maze.start.tx),
      y: centerY(this.maze.start.ty),
      tx: this.maze.start.tx,
      ty: this.maze.start.ty,
      dir: "left",
      desiredDir: "left",
      moving: false,
    };
  }

  private buildPredators(): void {
    const roster = this.buildRoster();
    this.predators = roster.map((kind, index) => {
      const denSpot = [
        { tx: 16, ty: 8 },
        { tx: 19, ty: 8 },
        { tx: 16, ty: 9 },
        { tx: 19, ty: 9 },
        { tx: 17, ty: 8 },
        { tx: 18, ty: 9 },
      ][index] ?? { tx: 18, ty: 8 };
      return {
        id: this.creatureId++,
        kind,
        x: centerX(denSpot.tx),
        y: centerY(denSpot.ty),
        tx: denSpot.tx,
        ty: denSpot.ty,
        dir: "up",
        moving: true,
        desiredDir: "up",
        state: "den",
        speed: kind === "lanternjaw" ? DRIFTER_SPEED : WANDER_SPEED,
        fixTx: null,
        fixTy: null,
        releaseAt: index * 5,
        heldInDen: false,
        linger: 0,
        searchTimer: 0,
        nextPingAt: this.simTime + 4 + this.rng.next(),
        minNextPingAt: this.simTime,
        hearingLock: false,
        chaseRamp: 0,
        alertUntil: 0,
        markedUntil: 0,
        flareTimer: FLARE_COOLDOWN * (0.6 + this.rng.next() * 0.8),
        flareCharge: 0,
        flareBloom: 0,
        flareFade: 0,
        flareRadius: 0,
      };
    });
  }

  private buildRoster(): PredatorKind[] {
    const roster: PredatorKind[] = ["lanternjaw", "gloamfin", "flarefish"];
    const extras: PredatorKind[] = ["gloamfin", "lanternjaw", "flarefish"];
    for (let i = 2; i <= Math.min(4, this.depth); i += 1) {
      roster.push(extras[i - 2]);
    }
    return roster;
  }

  private updateForager(): void {
    const desired = this.currentDesiredDir();
    this.forager.desiredDir = desired ?? this.forager.desiredDir;
    this.moveEntity(this.forager, FORAGER_SPEED, false);
    [this.forager.tx, this.forager.ty] = tileFromPoint(this.forager.x, this.forager.y);
    this.revealFromForager();
  }

  private currentDesiredDir(): Dir | null {
    if (this.heldKeys.has("ArrowUp") || this.heldKeys.has("KeyW")) return "up";
    if (this.heldKeys.has("ArrowDown") || this.heldKeys.has("KeyS")) return "down";
    if (this.heldKeys.has("ArrowLeft") || this.heldKeys.has("KeyA")) return "left";
    if (this.heldKeys.has("ArrowRight") || this.heldKeys.has("KeyD")) return "right";
    return null;
  }

  private fireSonar(sourcePredator?: Predator, tint: PulseTint = "cyan"): void {
    if (!sourcePredator && this.sonarCooldown > 0) return;
    const originTx = sourcePredator ? sourcePredator.tx : this.forager.tx;
    const originTy = sourcePredator ? sourcePredator.ty : this.forager.ty;
    const range = sourcePredator ? 9 : this.sonarRange();
    const { dist, dirs } = this.maze.bfs(originTx, originTy, range, true);
    this.pulses.push({
      id: this.pulseId++,
      source: sourcePredator ? "gloamfin" : "forager",
      tint,
      ox: originTx,
      oy: originTy,
      front: 0,
      range,
      distances: dist,
      waveDirs: dirs,
      foragerTriggered: false,
      predatorTriggered: new Set<number>(),
    });
    if (!sourcePredator) {
      this.sonarCooldown = SONAR_COOLDOWN;
      this.audio.play("sonar", this.muted);
    } else if (tint === "orange") {
      this.audio.play("ping", this.muted);
    } else {
      this.audio.play("ping", this.muted);
    }
  }

  private dropInk(): void {
    if (this.inkCooldown > 0) return;
    this.inkCooldown = INK_COOLDOWN;
    this.inkClouds.push({
      x: this.forager.x,
      y: this.forager.y,
      radius: INK_RADIUS,
      remaining: INK_DURATION,
    });
    this.audio.play("ink", this.muted);
  }

  private updatePulses(): void {
    const next: Pulse[] = [];
    for (const pulse of this.pulses) {
      pulse.front += SONAR_SPEED_TILES * DT;
      const justReached = pulse.front;
      for (let ty = 0; ty < GRID_ROWS; ty += 1) {
        for (let tx = 0; tx < GRID_COLS; tx += 1) {
          const dist = pulse.distances[ty][tx];
          if (!Number.isFinite(dist) || dist > pulse.range) continue;
          if (dist <= justReached) {
            if (pulse.source === "forager") {
              this.revealed[ty][tx] = true;
              this.pulseLitUntil[ty][tx] = Math.max(this.pulseLitUntil[ty][tx], this.simTime + 0.4);
              for (const [wx, wy] of [
                [tx + 1, ty],
                [tx - 1, ty],
                [tx, ty + 1],
                [tx, ty - 1],
              ]) {
                if (wx >= 0 && wy >= 0 && wx < GRID_COLS && wy < GRID_ROWS && this.maze.tileAt(wx, wy) === "#") {
                  this.revealed[wy][wx] = true;
                  this.pulseLitUntil[wy][wx] = Math.max(this.pulseLitUntil[wy][wx], this.simTime + 0.4);
                }
              }
            }
          }
        }
      }
      for (const predator of this.predators) {
        const dist = pulse.distances[predator.ty][predator.tx];
        if (!Number.isFinite(dist) || dist > pulse.front || pulse.predatorTriggered.has(predator.id)) continue;
        pulse.predatorTriggered.add(predator.id);
        if (pulse.source === "forager") {
          if (predator.kind !== "lanternjaw") predator.markedUntil = this.simTime + SONAR_MARK_DURATION;
          if (predator.kind === "gloamfin") this.acquireGloamfin(predator);
        }
      }
      if (pulse.source === "gloamfin") {
        const dist = pulse.distances[this.forager.ty][this.forager.tx];
        if (Number.isFinite(dist) && dist <= pulse.front && !pulse.foragerTriggered) {
          pulse.foragerTriggered = true;
          if (distance(this.forager.x, this.forager.y, centerX(pulse.ox), centerY(pulse.oy)) > 1) {
            const owner = this.predators.find((pred) => pred.kind === "gloamfin" && pred.tx === pulse.ox && pred.ty === pulse.oy) ?? null;
            if (owner) this.acquireGloamfin(owner);
          }
        }
      }
      if (pulse.front <= pulse.range + 0.8) next.push(pulse);
    }
    this.pulses = next;
  }

  private updateInk(): void {
    this.inkClouds = this.inkClouds
      .map((cloud) => ({ ...cloud, remaining: cloud.remaining - DT }))
      .filter((cloud) => cloud.remaining > 0);
  }

  private spawnDriftersIfNeeded(): void {
    if (this.planktonRemaining <= 0 || this.drifters.length >= 2) return;
    const nextAt = Math.floor(this.simTime / DRIFTER_SPAWN);
    const shouldSpawnAt = nextAt * DRIFTER_SPAWN;
    if (Math.abs(this.simTime - shouldSpawnAt) < DT * 0.75 && shouldSpawnAt > 0) {
      this.spawnDrifter();
    }
  }

  private updateDrifters(): void {
    for (const drifter of this.drifters) {
      if (this.creatureAIEnabled) {
        this.chooseWanderDirection(drifter, false);
      }
      this.moveEntity(drifter, DRIFTER_SPEED, true);
      [drifter.tx, drifter.ty] = tileFromPoint(drifter.x, drifter.y);
    }
  }

  private updatePredators(): void {
    for (const predator of this.predators) {
      [predator.tx, predator.ty] = tileFromPoint(predator.x, predator.y);
      predator.alertUntil = Math.max(predator.alertUntil - DT, 0);
      if (predator.state === "den") {
        if (!predator.heldInDen && this.screen === "playing" && this.simTime >= predator.releaseAt) {
          predator.state = "wander";
          predator.tx = this.maze.gate.tx;
          predator.ty = this.maze.gate.ty;
          predator.x = centerX(predator.tx);
          predator.y = centerY(predator.ty);
          predator.dir = "up";
        } else {
          continue;
        }
      }
      if (predator.kind === "flarefish") this.updateFlare(predator);
      if (!this.creatureAIEnabled) continue;
      if (predator.kind === "lanternjaw") this.updateLanternjaw(predator);
      if (predator.kind === "gloamfin") this.updateGloamfin(predator);
      if (predator.kind === "flarefish") this.updateFlarefish(predator);
      this.moveEntity(predator, predator.speed, true);
      [predator.tx, predator.ty] = tileFromPoint(predator.x, predator.y);
    }
  }

  private updateLanternjaw(predator: Predator): void {
    const canSee = this.sightDetects(predator);
    if (canSee) {
      predator.state = "chase";
      predator.fixTx = this.forager.tx;
      predator.fixTy = this.forager.ty;
      predator.linger = 2;
      predator.speed = WANDER_SPEED;
    } else if (predator.state === "chase") {
      predator.linger -= DT;
      if (predator.linger <= 0 || this.isSightBlinded(predator)) {
        predator.state = "wander";
        predator.fixTx = null;
        predator.fixTy = null;
      }
    }
    if (predator.state === "wander") {
      predator.speed = DRIFTER_SPEED;
      this.chooseWanderDirection(predator, false);
    } else {
      predator.speed = WANDER_SPEED;
      this.followFix(predator);
    }
  }

  private updateGloamfin(predator: Predator): void {
    const hearingRange = 64;
    const inHearing = distance(predator.x, predator.y, this.forager.x, this.forager.y) <= hearingRange;
    predator.hearingLock = inHearing;
    if (inHearing) this.acquireGloamfin(predator);
    if (!inHearing && this.simTime >= predator.nextPingAt && this.simTime >= predator.minNextPingAt) {
      this.fireSonar(predator, "violet");
      predator.nextPingAt = this.simTime + 4;
      predator.minNextPingAt = this.simTime + 3;
    }
    if (predator.state === "wander") {
      predator.speed = WANDER_SPEED;
      this.chooseWanderDirection(predator, true);
    } else if (predator.state === "chase") {
      this.followFix(predator);
      predator.speed = lerp(GLOAMFIN_CHASE_MIN, GLOAMFIN_CHASE_MAX, clamp(predator.chaseRamp / 2, 0, 1));
      predator.chaseRamp += DT;
      if (predator.fixTx === predator.tx && predator.fixTy === predator.ty) {
        if (predator.tx !== this.forager.tx || predator.ty !== this.forager.ty) {
          predator.state = "search";
          predator.searchTimer = 0;
          predator.speed = WANDER_SPEED;
        }
      }
    } else if (predator.state === "search") {
      predator.searchTimer += DT;
      predator.speed = WANDER_SPEED;
      this.chooseWanderDirection(predator, true);
      if (!inHearing && predator.searchTimer >= 1.2 && predator.searchTimer < 1.2 + DT && this.simTime >= predator.minNextPingAt) {
        this.fireSonar(predator, "orange");
        predator.nextPingAt = this.simTime + 4;
        predator.minNextPingAt = this.simTime + 3;
      }
      if (predator.searchTimer >= 5) {
        predator.state = "wander";
        predator.fixTx = null;
        predator.fixTy = null;
      }
    }
  }

  private updateFlarefish(predator: Predator): void {
    if (this.sightDetects(predator) && !this.isSightBlinded(predator)) {
      if (predator.state === "wander") this.raiseAlert(predator);
      predator.state = "chase";
      predator.fixTx = this.forager.tx;
      predator.fixTy = this.forager.ty;
      predator.linger = 2;
    } else if (predator.state === "chase") {
      predator.linger -= DT;
      if (predator.linger <= 0 || this.isSightBlinded(predator)) {
        predator.state = "wander";
        predator.fixTx = null;
        predator.fixTy = null;
        predator.flareTimer = FLARE_COOLDOWN;
      }
    }
    if (predator.state === "wander") {
      predator.speed = WANDER_SPEED;
      this.chooseWanderDirection(predator, true);
    } else {
      predator.speed = WANDER_SPEED;
      this.followFix(predator);
    }
  }

  private updateFlare(predator: Predator): void {
    if (predator.kind !== "flarefish" || predator.state !== "wander") {
      predator.flareRadius = 0;
      predator.flareCharge = 0;
      predator.flareBloom = 0;
      predator.flareFade = 0;
      return;
    }
    if (predator.flareCharge > 0) {
      predator.flareCharge = Math.max(0, predator.flareCharge - DT);
      if (predator.flareCharge <= 0) {
        predator.flareBloom = FLARE_BLOOM;
        predator.flareRadius = FLARE_RADIUS;
        this.audio.play("flare", this.muted);
      }
    } else if (predator.flareBloom > 0) {
      predator.flareBloom = Math.max(0, predator.flareBloom - DT);
      predator.flareRadius = FLARE_RADIUS;
      this.raiseAlertIfFlareCaught(predator);
      if (predator.flareBloom <= 0) predator.flareFade = FLARE_FADE;
    } else if (predator.flareFade > 0) {
      predator.flareFade = Math.max(0, predator.flareFade - DT);
      predator.flareRadius = FLARE_RADIUS * (predator.flareFade / FLARE_FADE);
    } else {
      predator.flareRadius = 0;
      predator.flareTimer -= DT;
      if (predator.flareTimer <= FLARE_CHARGE) {
        predator.flareCharge = FLARE_CHARGE;
        predator.flareTimer = FLARE_COOLDOWN;
      }
    }
  }

  private consumePlankton(): void {
    if (this.plankton[this.forager.ty]?.[this.forager.tx]) {
      this.plankton[this.forager.ty][this.forager.tx] = false;
      this.planktonRemaining -= 1;
      this.score += 10;
      this.brightness = clamp(this.brightness + 0.34, 0, 1);
      this.brightnessHold = 1;
      this.audio.play("plankton", this.muted);
      if (this.planktonRemaining <= 0) {
        this.score += 500;
        this.screen = "cleared";
        this.clearedTimer = 1.8;
        this.audio.play("descend", this.muted);
      }
    }
  }

  private checkDrifterEat(): void {
    this.drifters = this.drifters.filter((drifter) => {
      if (drifter.tx === this.forager.tx && drifter.ty === this.forager.ty) {
        this.score += 200;
        return false;
      }
      return true;
    });
  }

  private checkHits(): void {
    for (const predator of this.predators) {
      if (distance(predator.x, predator.y, this.forager.x, this.forager.y) < 18) {
        this.audio.play("caught", this.muted);
        this.lives -= 1;
        if (this.lives <= 0) {
          this.finalDepthReached = Math.max(this.finalDepthReached, this.depth);
          this.screen = "gameover";
          this.gameOverIndex = 0;
        } else {
          this.resetBoard(false);
          this.screen = "countdown";
        }
        return;
      }
    }
  }

  private moveEntity(entity: Mover, speed: number, predator: boolean): void {
    const desired = entity.desiredDir ?? entity.dir;
    if (desired && isOpposite(desired, entity.dir)) entity.dir = desired;
    let remaining = speed * DT;
    while (remaining > 0.0001) {
      const [tx, ty] = tileFromPoint(entity.x, entity.y);
      const cx = centerX(tx);
      const cy = centerY(ty);
      if (Math.abs(entity.x - cx) < 0.01) entity.x = cx;
      if (Math.abs(entity.y - cy) < 0.01) entity.y = cy;
      const atCenter = entity.x === cx && entity.y === cy;
      if (atCenter && desired) {
        const [dx, dy] = this.maze.nextTile(tx, ty, desired);
        const canTurn = predator ? this.maze.isPredatorOpen(dx, dy) : this.maze.isForagerOpen(dx, dy);
        if (canTurn) entity.dir = desired;
      }
      const [nx, ny] = this.maze.nextTile(tx, ty, entity.dir);
      const canContinue = predator ? this.maze.isPredatorOpen(nx, ny) : this.maze.isForagerOpen(nx, ny);
      if (atCenter && !canContinue) {
        entity.moving = false;
        return;
      }
      entity.moving = true;
      const [vx, vy] = dirVector(entity.dir);
      const nextCenter = entity.dir === "left"
        ? cx - TILE
        : entity.dir === "right"
          ? cx + TILE
          : entity.dir === "up"
            ? cy - TILE
            : cy + TILE;
      const distToCenter = entity.dir === "left"
        ? entity.x - nextCenter
        : entity.dir === "right"
          ? nextCenter - entity.x
          : entity.dir === "up"
            ? entity.y - nextCenter
            : nextCenter - entity.y;
      const step = Math.min(remaining, Math.max(0.0001, distToCenter));
      entity.x += vx * step;
      entity.y += vy * step;
      if (this.maze.wrapRow === ty) {
        if (entity.x < ORIGIN_X) entity.x += MAZE_W;
        if (entity.x > ORIGIN_X + MAZE_W) entity.x -= MAZE_W;
      }
      remaining -= step;
    }
  }

  private revealFromForager(): void {
    const vision = this.windowRadius();
    const light = this.visionRadius();
    for (let ty = 0; ty < GRID_ROWS; ty += 1) {
      for (let tx = 0; tx < GRID_COLS; tx += 1) {
        const [cx, cy] = this.maze.center(tx, ty);
        const dist = distance(cx, cy, this.forager.x, this.forager.y);
        if (dist <= vision && dist <= light && lineOfSight(this.maze.tiles, this.forager.x, this.forager.y, cx, cy, this.maze.tileAt(tx, ty) === "#")) {
          this.revealed[ty][tx] = true;
        }
      }
    }
  }

  private chooseWanderDirection(entity: Mover & { tx: number; ty: number }, predator: boolean): void {
    const cx = centerX(entity.tx);
    const cy = centerY(entity.ty);
    if (Math.abs(entity.x - cx) > 0.01 || Math.abs(entity.y - cy) > 0.01) return;
    const options = this.maze.getChoices(entity.tx, entity.ty, predator);
    if (options.length <= 1) {
      entity.desiredDir = options[0] ?? entity.dir;
      return;
    }
    const filtered = options.filter((dir) => !isOpposite(dir, entity.dir));
    entity.desiredDir = this.rng.pick(filtered.length ? filtered : options);
  }

  private followFix(predator: Predator): void {
    if (predator.fixTx == null || predator.fixTy == null) {
      predator.state = "wander";
      return;
    }
    const distMap = this.maze.bfs(predator.fixTx, predator.fixTy, Infinity, true).dist;
    const options = this.maze.getChoices(predator.tx, predator.ty, true);
    let best = predator.dir;
    let bestDist = Infinity;
    for (const dir of options) {
      const [nx, ny] = this.maze.nextTile(predator.tx, predator.ty, dir);
      if (distMap[ny]?.[nx] < bestDist) {
        best = dir;
        bestDist = distMap[ny][nx];
      }
    }
    if (!isOpposite(best, predator.dir)) {
      const turned = best !== predator.dir &&
        ((best === "left" || best === "right") !== (predator.dir === "left" || predator.dir === "right"));
      if (predator.kind === "gloamfin" && turned) predator.chaseRamp = 0;
    }
    predator.desiredDir = best;
  }

  private sightDetects(predator: Predator): boolean {
    const range = 128 + 192 * this.brightness;
    if (distance(predator.x, predator.y, this.forager.x, this.forager.y) > range) return false;
    if (this.isSightBlinded(predator)) return false;
    return lineOfSight(this.maze.tiles, predator.x, predator.y, this.forager.x, this.forager.y, false);
  }

  private isSightBlinded(predator: Predator): boolean {
    if (predator.kind === "gloamfin") return false;
    return this.inkClouds.some((cloud) => {
      const onPred = distance(predator.x, predator.y, cloud.x, cloud.y) <= cloud.radius;
      const onLine = lineIntersectsCircle(predator.x, predator.y, this.forager.x, this.forager.y, cloud.x, cloud.y, cloud.radius);
      return onPred || onLine;
    });
  }

  private raiseAlert(predator: Predator): void {
    predator.alertUntil = ALERT_DURATION;
  }

  private acquireGloamfin(predator: Predator): void {
    predator.state = "chase";
    predator.fixTx = this.forager.tx;
    predator.fixTy = this.forager.ty;
    predator.chaseRamp = 2;
    predator.alertUntil = ALERT_DURATION;
  }

  private raiseAlertIfFlareCaught(predator: Predator): void {
    if (this.isSightBlinded(predator)) return;
    if (distance(predator.x, predator.y, this.forager.x, this.forager.y) <= FLARE_RADIUS) {
      if (predator.state === "wander") this.raiseAlert(predator);
      predator.state = "chase";
      predator.fixTx = this.forager.tx;
      predator.fixTy = this.forager.ty;
      predator.linger = 2;
    }
  }

  private sonarRange(): number {
    return Math.max(5, 9 - (this.depth - 1));
  }

  visionRadius(): number {
    return 96 + 64 * this.brightness;
  }

  windowRadius(): number {
    return 192 + 128 * this.brightness;
  }

  tileVisibility(tx: number, ty: number): Visibility {
    let lit = false;
    const [cx, cy] = this.maze.center(tx, ty);
    const inWindow = distance(cx, cy, this.forager.x, this.forager.y) <= this.windowRadius();
    if (inWindow && distance(cx, cy, this.forager.x, this.forager.y) <= this.visionRadius() &&
      lineOfSight(this.maze.tiles, this.forager.x, this.forager.y, cx, cy, this.maze.tileAt(tx, ty) === "#")) {
      lit = true;
    }
    if (this.pulseLitUntil[ty][tx] > this.simTime) lit = true;
    for (const predator of this.predators) {
      if (predator.kind === "flarefish" && predator.flareRadius > 0 && distance(cx, cy, predator.x, predator.y) <= predator.flareRadius) {
        lit = true;
        this.revealed[ty][tx] = true;
      }
    }
    if (lit) return "l";
    if (this.revealed[ty][tx]) return "r";
    return "u";
  }

  predatorLit(predator: Predator): boolean {
    if (predator.alertUntil > 0 || predator.markedUntil > this.simTime) return true;
    if (predator.kind === "flarefish" && predator.flareRadius > 0) return true;
    for (const other of this.predators) {
      if (other.kind === "flarefish" && other.flareRadius > 0 && distance(predator.x, predator.y, other.x, other.y) <= other.flareRadius) {
        return true;
      }
    }
    return distance(predator.x, predator.y, this.forager.x, this.forager.y) <= this.visionRadius() &&
      lineOfSight(this.maze.tiles, this.forager.x, this.forager.y, predator.x, predator.y, false);
  }

  snapshot() {
    const visibility = Array.from({ length: GRID_ROWS }, (_, ty) =>
      Array.from({ length: GRID_COLS }, (_, tx) => this.tileVisibility(tx, ty)).join(""),
    );
    return {
      version: 1,
      screen: this.screen,
      depth: this.depth,
      score: this.score,
      lives: this.lives,
      muted: this.muted,
      planktonRemaining: this.planktonRemaining,
      brightness: Number(this.brightness.toFixed(4)),
      visionRadius: this.visionRadius(),
      windowRadius: this.windowRadius(),
      sonar: {
        ready: this.sonarCooldown <= 0,
        cooldown: Number(this.sonarCooldown.toFixed(3)),
        range: this.sonarRange(),
      },
      ink: {
        ready: this.inkCooldown <= 0,
        cooldown: Number(this.inkCooldown.toFixed(3)),
      },
      grid: {
        cols: GRID_COLS,
        rows: GRID_ROWS,
        tile: TILE,
        originX: ORIGIN_X,
        originY: ORIGIN_Y,
      },
      tiles: this.maze.tiles.map((row) => row.join("")),
      visibility,
      forager: {
        x: this.forager.x,
        y: this.forager.y,
        tx: this.forager.tx,
        ty: this.forager.ty,
        dir: this.forager.dir,
        moving: this.forager.moving,
      },
      drifters: this.drifters.map((drifter) => ({
        x: drifter.x,
        y: drifter.y,
        tx: drifter.tx,
        ty: drifter.ty,
      })),
      predators: this.predators.map((predator) => ({
        kind: predator.kind,
        x: predator.x,
        y: predator.y,
        tx: predator.tx,
        ty: predator.ty,
        dir: predator.dir,
        state: predator.state,
        speed: predator.speed,
        alert: predator.alertUntil > 0,
        lit: this.predatorLit(predator),
        detectRange: predator.kind === "gloamfin" ? null : 128 + 192 * this.brightness,
        hearingRange: predator.kind === "gloamfin" ? 64 : null,
        hearingLock: predator.kind === "gloamfin" ? predator.hearingLock : null,
        flareCharging: predator.kind === "flarefish" ? predator.flareCharge > 0 : null,
        flaring: predator.kind === "flarefish" ? predator.flareBloom > 0 || predator.flareFade > 0 : null,
        flareRadius: predator.kind === "flarefish" ? predator.flareRadius : null,
      })),
      pulses: this.pulses.map((pulse) => ({
        source: pulse.source,
        tint: pulse.tint,
        ox: pulse.ox,
        oy: pulse.oy,
        front: Number(pulse.front.toFixed(3)),
        range: pulse.range,
      })),
      inkClouds: this.inkClouds.map((cloud) => ({
        x: cloud.x,
        y: cloud.y,
        radius: cloud.radius,
        remaining: Number(cloud.remaining.toFixed(3)),
      })),
      simTime: Number(this.simTime.toFixed(4)),
    };
  }
}

function lineIntersectsCircle(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cx: number,
  cy: number,
  radius: number,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : clamp(((cx - x1) * dx + (cy - y1) * dy) / lengthSq, 0, 1);
  const px = x1 + dx * t;
  const py = y1 + dy * t;
  return distance(px, py, cx, cy) <= radius;
}

class Renderer {
  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    private readonly assets: Assets,
    private readonly core: GameCore,
  ) {}

  draw(): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, STAGE_W, STAGE_H);
    ctx.fillStyle = COLORS.fog;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    this.drawMazeBackdrop();
    if (this.core.screen === "title") this.drawTitle();
    else if (this.core.screen === "howto") this.drawHowTo();
    else {
      this.drawGameplay();
      if (this.core.screen === "countdown") this.drawCountdown();
      if (this.core.screen === "paused") this.drawPause();
      if (this.core.screen === "cleared") this.drawCleared();
      if (this.core.screen === "gameover") this.drawGameOver();
    }
    if (this.core.debugOverlay) this.drawDebugOverlay();
  }

  private drawMazeBackdrop(): void {
    const ctx = this.ctx;
    ctx.fillStyle = COLORS.fog;
    ctx.fillRect(ORIGIN_X, ORIGIN_Y, MAZE_W, MAZE_H);
    this.drawMazeTerrain(true);
  }

  private drawGameplay(): void {
    this.drawMazeTerrain(false);
    this.drawPulses();
    this.drawCreatures();
    this.drawHud();
  }

  private drawMazeTerrain(menuMode: boolean): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ORIGIN_X, ORIGIN_Y, MAZE_W, MAZE_H);
    ctx.clip();
    const windowRadius = this.core.windowRadius();
    const foragerGlow = ctx.createRadialGradient(
      this.core.forager.x,
      this.core.forager.y,
      32,
      this.core.forager.x,
      this.core.forager.y,
      windowRadius,
    );
    foragerGlow.addColorStop(0, alpha(COLORS.forager, menuMode ? 0.06 : 0.17));
    foragerGlow.addColorStop(1, alpha(COLORS.forager, 0));
    ctx.fillStyle = COLORS.fog;
    ctx.fillRect(ORIGIN_X, ORIGIN_Y, MAZE_W, MAZE_H);
    ctx.fillStyle = foragerGlow;
    if (!menuMode) ctx.fillRect(ORIGIN_X, ORIGIN_Y, MAZE_W, MAZE_H);
    for (let ty = 0; ty < GRID_ROWS; ty += 1) {
      for (let tx = 0; tx < GRID_COLS; tx += 1) {
        const tile = this.core.maze.tileAt(tx, ty);
        let vis: Visibility = menuMode ? "r" : this.core.tileVisibility(tx, ty);
        const [cx, cy] = this.core.maze.center(tx, ty);
        const inWindow = distance(cx, cy, this.core.forager.x, this.core.forager.y) <= windowRadius;
        const inFlare = this.core.predators.some(
          (predator) =>
            predator.kind === "flarefish" &&
            predator.flareRadius > 0 &&
            distance(cx, cy, predator.x, predator.y) <= predator.flareRadius,
        );
        if (!menuMode && !inWindow && !inFlare) vis = "u";
        const frame =
          tile === "#"
            ? this.core.maze.wallFrames[ty][tx]
            : tile === "g"
              ? 18
              : tile === "d"
                ? 16
                : vis === "u"
                  ? 17
                  : 16;
        const image = this.assets.trench[frame];
        const x = ORIGIN_X + tx * TILE;
        const y = ORIGIN_Y + ty * TILE;
        if (image) ctx.drawImage(image, x, y, TILE, TILE);
        if (vis === "u") continue;
        if (vis === "r") {
          ctx.fillStyle = alpha(COLORS.fog, 0.56);
          ctx.fillRect(x, y, TILE, TILE);
        }
        if (this.core.plankton[ty][tx] && tile === ".") {
          ctx.fillStyle = vis === "l" ? COLORS.plankton : alpha(COLORS.plankton, 0.32);
          ctx.shadowColor = COLORS.plankton;
          ctx.shadowBlur = vis === "l" ? 18 : 0;
          ctx.beginPath();
          ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
        }
      }
    }
    ctx.fillStyle = COLORS.fog;
    if (!menuMode) {
      ctx.globalCompositeOperation = "source-over";
      ctx.beginPath();
      ctx.rect(ORIGIN_X, ORIGIN_Y, MAZE_W, MAZE_H);
      ctx.arc(this.core.forager.x, this.core.forager.y, windowRadius, 0, Math.PI * 2, true);
      ctx.fill("evenodd");
    }
    ctx.restore();
  }

  private drawCreatures(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ORIGIN_X, ORIGIN_Y, MAZE_W, MAZE_H);
    ctx.clip();
    for (const drifter of this.core.drifters) {
      this.drawAmberGlow(drifter.x, drifter.y);
      if (this.creatureBodyVisible(drifter.x, drifter.y)) {
        const frame = Math.floor(this.core.simTime * 8) % 8;
        ctx.drawImage(this.assets.drifter[frame], drifter.x - 16, drifter.y - 16, 32, 32);
      }
    }
    for (const predator of this.core.predators) {
      if (predator.kind === "lanternjaw") this.drawAmberGlow(predator.x, predator.y);
      if (this.core.predatorLit(predator)) {
        this.drawPredator(predator);
      }
      if (predator.alertUntil > 0) this.drawAlert(predator);
      if (predator.kind === "flarefish" && (predator.flareCharge > 0 || predator.flareBloom > 0 || predator.flareFade > 0)) {
        this.drawFlare(predator);
      }
    }
    this.drawInk();
    this.drawForager();
    ctx.restore();
  }

  private drawPredator(predator: Predator): void {
    const ctx = this.ctx;
    const frame = this.frameForDir(predator.dir, predator.kind === "lanternjaw" ? 2 : 2);
    let image: HTMLImageElement;
    if (predator.kind === "lanternjaw") {
      if (predator.state === "wander") {
        image = this.assets.lanternjaw[8 + (Math.floor(this.core.simTime * 8) % 8)];
      } else {
        image = this.assets.lanternjaw[frame + (Math.floor(this.core.simTime * 7) % 2)];
      }
    } else if (predator.kind === "gloamfin") {
      image = this.assets.gloamfin[frame + (Math.floor(this.core.simTime * 8) % 2)];
    } else {
      image = this.assets.flarefish[frame + (Math.floor(this.core.simTime * 8) % 2)];
    }
    ctx.drawImage(image, predator.x - 16, predator.y - 16, 32, 32);
  }

  private drawForager(): void {
    const ctx = this.ctx;
    const frame = this.frameForDir(this.core.forager.dir, 2) + (this.core.forager.moving ? Math.floor(this.core.simTime * 9) % 2 : 0);
    const vision = this.core.visionRadius();
    const glow = ctx.createRadialGradient(
      this.core.forager.x,
      this.core.forager.y,
      8,
      this.core.forager.x,
      this.core.forager.y,
      vision,
    );
    glow.addColorStop(0, alpha(COLORS.forager, 0.35));
    glow.addColorStop(1, alpha(COLORS.forager, 0));
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(this.core.forager.x, this.core.forager.y, vision, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(this.assets.forager[frame], this.core.forager.x - 16, this.core.forager.y - 16, 32, 32);
  }

  private drawAmberGlow(x: number, y: number): void {
    const ctx = this.ctx;
    if (!this.creatureBodyVisible(x, y)) return;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, 18);
    glow.addColorStop(0, alpha(COLORS.amber, 0.95));
    glow.addColorStop(0.25, alpha(COLORS.amber, 0.45));
    glow.addColorStop(1, alpha(COLORS.amber, 0));
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";
  }

  private creatureBodyVisible(x: number, y: number): boolean {
    return distance(x, y, this.core.forager.x, this.core.forager.y) <= this.core.windowRadius();
  }

  private drawAlert(predator: Predator): void {
    const ctx = this.ctx;
    const color =
      predator.kind === "gloamfin"
        ? COLORS.gloam
        : predator.kind === "flarefish"
          ? COLORS.flare
          : COLORS.amber;
    const progress = predator.alertUntil / ALERT_DURATION;
    ctx.globalCompositeOperation = "screen";
    const burst = ctx.createRadialGradient(predator.x, predator.y, 0, predator.x, predator.y, 52 * (1.1 - progress));
    burst.addColorStop(0, alpha(color, 0.8 * progress));
    burst.addColorStop(1, alpha(color, 0));
    ctx.fillStyle = burst;
    ctx.beginPath();
    ctx.arc(predator.x, predator.y, 52 * (1.1 - progress), 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";
  }

  private drawFlare(predator: Predator): void {
    const ctx = this.ctx;
    const total = predator.flareCharge > 0 ? FLARE_CHARGE : predator.flareBloom > 0 ? FLARE_BLOOM : FLARE_FADE;
    const remaining = predator.flareCharge || predator.flareBloom || predator.flareFade;
    const t = 1 - remaining / total;
    const frames = predator.flareCharge > 0 ? [0, 1, 2] : predator.flareBloom > 0 ? [3, 4, 5] : [6, 7];
    const index = frames[Math.min(frames.length - 1, Math.floor(t * frames.length))];
    const size = FLARE_RADIUS * 2;
    ctx.globalCompositeOperation = "screen";
    ctx.drawImage(this.assets.flareBloom[index], predator.x - size / 2, predator.y - size / 2, size, size);
    ctx.globalCompositeOperation = "source-over";
  }

  private drawInk(): void {
    const ctx = this.ctx;
    for (const cloud of this.core.inkClouds) {
      const alphaValue = clamp(cloud.remaining / INK_DURATION, 0.2, 0.9);
      const gradient = ctx.createRadialGradient(cloud.x, cloud.y, 12, cloud.x, cloud.y, cloud.radius);
      gradient.addColorStop(0, alpha(COLORS.ink, alphaValue));
      gradient.addColorStop(1, alpha(COLORS.ink, 0));
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(cloud.x, cloud.y, cloud.radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawPulses(): void {
    const ctx = this.ctx;
    ctx.save();
    for (const pulse of this.core.pulses) {
      const color =
        pulse.tint === "cyan" ? COLORS.sonar : pulse.tint === "violet" ? COLORS.gloam : COLORS.flare;
      ctx.strokeStyle = alpha(color, 0.8);
      ctx.lineWidth = 3;
      ctx.shadowColor = color;
      ctx.shadowBlur = 14;
      for (let ty = 0; ty < GRID_ROWS; ty += 1) {
        for (let tx = 0; tx < GRID_COLS; tx += 1) {
          const dist = pulse.distances[ty][tx];
          if (!Number.isFinite(dist) || Math.abs(dist - pulse.front) > 0.6) continue;
          const [cx, cy] = this.core.maze.center(tx, ty);
          const dir = pulse.waveDirs[ty][tx];
          const angle =
            dir === "up" ? -Math.PI / 2 : dir === "down" ? Math.PI / 2 : dir === "left" ? Math.PI : 0;
          ctx.beginPath();
          ctx.arc(cx, cy, 10 + (pulse.front - dist) * 8, angle - 1, angle + 1);
          ctx.stroke();
        }
      }
      ctx.beginPath();
      ctx.arc(centerX(pulse.ox), centerY(pulse.oy), Math.min(pulse.front * 6, 16), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawHud(): void {
    const ctx = this.ctx;
    ctx.fillStyle = COLORS.fog;
    ctx.fillRect(0, 0, STAGE_W, HUD_TOP);
    ctx.fillRect(0, STAGE_H - HUD_BOTTOM, STAGE_W, HUD_BOTTOM);
    ctx.fillStyle = COLORS.text;
    ctx.font = "700 48px monospace";
    ctx.fillText(String(this.core.score).padStart(6, "0"), 36, 54);
    ctx.fillStyle = COLORS.secondary;
    ctx.font = "18px monospace";
    ctx.fillText("KINDLE", STAGE_W - 122, 30);
    for (let i = 0; i < this.core.lives; i += 1) {
      ctx.drawImage(this.assets.forager[6], 28 + i * 34, STAGE_H - 54, 24, 24);
    }
    this.drawGauge(420, STAGE_H - 44, 160, 14, 1 - this.core.sonarCooldown / SONAR_COOLDOWN, COLORS.sonar, "SONAR");
    this.drawGauge(650, STAGE_H - 44, 160, 14, 1 - this.core.inkCooldown / INK_COOLDOWN, COLORS.flare, "INK");
    ctx.fillStyle = COLORS.text;
    ctx.font = "20px monospace";
    ctx.fillText(`DEPTH ${this.core.depth}`, STAGE_W - 150, STAGE_H - 22);
  }

  private drawGauge(x: number, y: number, w: number, h: number, fill: number, color: string, label: string): void {
    const ctx = this.ctx;
    ctx.fillStyle = alpha(COLORS.rim, 0.4);
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = alpha(color, 0.9);
    ctx.fillRect(x, y, w * clamp(fill, 0, 1), h);
    ctx.strokeStyle = alpha(COLORS.text, 0.22);
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = COLORS.secondary;
    ctx.font = "14px monospace";
    ctx.fillText(label, x, y - 8);
  }

  private drawTitle(): void {
    this.drawMazeTerrain(true);
    const ctx = this.ctx;
    ctx.fillStyle = alpha(COLORS.fog, 0.5);
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    ctx.textAlign = "center";
    ctx.fillStyle = COLORS.text;
    ctx.font = "700 92px monospace";
    ctx.fillText("FATHOM", STAGE_W / 2, 210);
    ctx.fillStyle = COLORS.secondary;
    ctx.font = "28px monospace";
    ctx.fillText("HUNT IN THE DARK", STAGE_W / 2, 258);
    const items = ["DIVE", "HOW TO PLAY"];
    ctx.font = "32px monospace";
    items.forEach((item, index) => {
      const selected = this.core.titleIndex === index;
      ctx.fillStyle = selected ? COLORS.forager : COLORS.text;
      ctx.fillText(item, STAGE_W / 2, 360 + index * 54);
    });
    ctx.textAlign = "left";
  }

  private drawHowTo(): void {
    const ctx = this.ctx;
    ctx.fillStyle = alpha(COLORS.fog, 0.82);
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    ctx.fillStyle = COLORS.text;
    ctx.font = "700 44px monospace";
    ctx.fillText("HOW TO PLAY", 80, 110);
    ctx.font = "22px monospace";
    const lines = [
      "MOVE: ARROWS OR WASD",
      "SONAR: SPACE",
      "INK: SHIFT",
      "PAUSE: ESC OR P",
      "MUTE: M",
      "",
      "LANTERNJAW HUNTS YOUR LIGHT. GO DIM OR INK IT.",
      "GLOAMFIN HUNTS SOUND. CORNER IT; DO NOT FEED IT PINGS.",
      "FLAREFISH HUNTS IN ITS FLARE. STAY OUT OF THE ORANGE DISC OR INK IT.",
      "",
      "LIGHT TRAVELS STRAIGHT. SONAR BENDS THROUGH CORRIDORS.",
      "EAT PLANKTON TO GROW YOUR LIGHT AND VISION WINDOW.",
      "",
      "PRESS ESC, ENTER, OR SPACE TO RETURN.",
    ];
    lines.forEach((line, index) => {
      ctx.fillStyle = line ? COLORS.text : COLORS.secondary;
      ctx.fillText(line, 80, 170 + index * 34);
    });
  }

  private drawCountdown(): void {
    const ctx = this.ctx;
    const value = Math.max(1, Math.ceil(this.core.countdown));
    ctx.fillStyle = alpha(COLORS.fog, 0.35);
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    ctx.textAlign = "center";
    ctx.fillStyle = COLORS.text;
    ctx.font = "700 72px monospace";
    ctx.fillText("DIVE", STAGE_W / 2, 260);
    ctx.font = "700 128px monospace";
    ctx.fillStyle = COLORS.forager;
    ctx.fillText(String(value), STAGE_W / 2, 390);
    ctx.textAlign = "left";
  }

  private drawPause(): void {
    const ctx = this.ctx;
    ctx.fillStyle = alpha(COLORS.fog, 0.62);
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    ctx.textAlign = "center";
    ctx.fillStyle = COLORS.text;
    ctx.font = "700 56px monospace";
    ctx.fillText("PAUSED", STAGE_W / 2, 230);
    ["RESUME", "RESTART", "QUIT TO MENU"].forEach((item, index) => {
      ctx.fillStyle = this.core.pauseIndex === index ? COLORS.forager : COLORS.text;
      ctx.font = "28px monospace";
      ctx.fillText(item, STAGE_W / 2, 320 + index * 48);
    });
    ctx.textAlign = "left";
  }

  private drawCleared(): void {
    const ctx = this.ctx;
    ctx.fillStyle = alpha(COLORS.fog, 0.42);
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    ctx.textAlign = "center";
    ctx.fillStyle = COLORS.text;
    ctx.font = "700 64px monospace";
    ctx.fillText(`DEPTH ${this.core.depth} CLEARED`, STAGE_W / 2, 340);
    ctx.textAlign = "left";
  }

  private drawGameOver(): void {
    const ctx = this.ctx;
    ctx.fillStyle = alpha(COLORS.fog, 0.76);
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    ctx.textAlign = "center";
    ctx.fillStyle = COLORS.text;
    ctx.font = "700 86px monospace";
    ctx.fillText("GAME OVER", STAGE_W / 2, 220);
    ctx.font = "28px monospace";
    ctx.fillText(`SCORE ${this.core.score}`, STAGE_W / 2, 304);
    ctx.fillText(`DEPTH REACHED ${this.core.finalDepthReached}`, STAGE_W / 2, 346);
    ["PLAY AGAIN", "MENU"].forEach((item, index) => {
      ctx.fillStyle = this.core.gameOverIndex === index ? COLORS.forager : COLORS.text;
      ctx.fillText(item, STAGE_W / 2, 436 + index * 50);
    });
    ctx.textAlign = "left";
  }

  private drawDebugOverlay(): void {
    const ctx = this.ctx;
    const snapshot = this.core.snapshot();
    ctx.fillStyle = alpha("#000000", 0.76);
    ctx.fillRect(12, 12, 430, 220);
    ctx.fillStyle = COLORS.text;
    ctx.font = "16px monospace";
    const rows = [
      `screen=${snapshot.screen} depth=${snapshot.depth}`,
      `score=${snapshot.score} lives=${snapshot.lives} plankton=${snapshot.planktonRemaining}`,
      `G=${snapshot.brightness.toFixed(2)} V=${snapshot.visionRadius.toFixed(1)} R=${snapshot.windowRadius.toFixed(1)}`,
      `sonar=${snapshot.sonar.cooldown.toFixed(2)} ink=${snapshot.ink.cooldown.toFixed(2)}`,
      `forager=(${snapshot.forager.tx},${snapshot.forager.ty}) ${snapshot.forager.dir} moving=${snapshot.forager.moving}`,
      ...snapshot.predators.map(
        (predator) =>
          `${predator.kind} ${predator.state} (${predator.tx},${predator.ty}) speed=${predator.speed.toFixed(1)} alert=${predator.alert}`,
      ),
    ];
    rows.forEach((line, index) => ctx.fillText(line, 22, 36 + index * 22));
  }

  private frameForDir(dir: Dir, span: number): number {
    const base = dir === "down" ? 0 : dir === "up" ? span : dir === "left" ? span * 2 : span * 3;
    return base;
  }
}

async function loadFrames(
  globbed: Record<string, string>,
  folder: string,
): Promise<HTMLImageElement[]> {
  const entries = Object.entries(globbed)
    .filter(([path]) => path.includes(`/assets/${folder}/`))
    .sort((a, b) => {
      const ai = Number(a[0].match(/\/(\d+)\.png$/)?.[1] ?? 0);
      const bi = Number(b[0].match(/\/(\d+)\.png$/)?.[1] ?? 0);
      return ai - bi;
    });
  return Promise.all(
    entries.map(([, url]) => {
      const image = new Image();
      image.src = url;
      return image.decode().then(() => image);
    }),
  );
}

async function loadAssets(): Promise<Assets> {
  const files = import.meta.glob("../assets/**/*.png", {
    eager: true,
    query: "?url",
    import: "default",
  }) as Record<string, string>;
  return {
    forager: await loadFrames(files, "glimmerfin"),
    lanternjaw: await loadFrames(files, "lanternjaw"),
    gloamfin: await loadFrames(files, "gloamfin"),
    flarefish: await loadFrames(files, "flarefish"),
    drifter: await loadFrames(files, "drifter"),
    flareBloom: await loadFrames(files, "flare-bloom"),
    trench: await loadFrames(files, "trench-walls"),
  };
}

async function main(): Promise<void> {
  const root = document.querySelector<HTMLDivElement>("#app");
  if (!root) throw new Error("Missing app root");
  const shell = document.createElement("div");
  shell.className = "shell";
  const canvas = document.createElement("canvas");
  canvas.width = STAGE_W;
  canvas.height = STAGE_H;
  shell.append(canvas);
  root.append(shell);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D unavailable");
  ctx.imageSmoothingEnabled = false;

  const assets = await loadAssets();
  const audio = new AudioManager();
  const core = new GameCore(audio);
  const renderer = new Renderer(ctx, assets, core);

  const api = {
    version: 1,
    reset: (options?: { seed?: number }) => core.reset(options?.seed ?? 1),
    step: (ticks: number) => core.step(ticks),
    setAutoStep: (enabled: boolean) => core.setAutoStep(enabled),
    snapshot: () => core.snapshot(),
    startDive: () => core.startDive(),
    beginPlay: () => core.beginPlay(),
    setDepth: (depth: number) => core.setDepth(depth),
    setForager: (state: { tx?: number; ty?: number; dir?: Dir }) => core.setForagerState(state),
    setBrightness: (value: number) => core.setBrightness(value),
    setPredator: (
      kind: PredatorKind,
      state: { tx?: number; ty?: number; dir?: Dir; mode?: PredatorState },
    ) => core.setPredatorState(kind, state),
    spawnDrifter: (state?: { tx?: number; ty?: number }) => core.spawnDrifter(state),
    setCreatureAI: (enabled: boolean) => core.setCreatureAI(enabled),
    poseLastPlankton: () => core.poseLastPlankton(),
    clearCooldowns: () => core.clearCooldowns(),
    keyDown: (code: string) => core.keyDown(code),
    keyUp: (code: string) => core.keyUp(code),
    press: (code: string) => core.press(code),
  };
  (window as typeof window & { __fathom?: typeof api }).__fathom = api;

  window.addEventListener("keydown", (event) => {
    const actionKeys = new Set([
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
      "KeyW",
      "KeyA",
      "KeyS",
      "KeyD",
      "Space",
      "ShiftLeft",
      "ShiftRight",
      "Escape",
      "Enter",
      "KeyP",
      "KeyM",
      "Backquote",
    ]);
    if (actionKeys.has(event.code)) event.preventDefault();
    audio.unlock();
    core.keyDown(event.code);
  });
  window.addEventListener("keyup", (event) => {
    core.keyUp(event.code);
  });

  let last = performance.now();
  let accumulator = 0;
  const resize = () => {
    const scale = Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H);
    canvas.style.width = `${Math.floor(STAGE_W * scale)}px`;
    canvas.style.height = `${Math.floor(STAGE_H * scale)}px`;
  };
  resize();
  window.addEventListener("resize", resize);

  const frame = (now: number) => {
    const delta = Math.min(0.25, (now - last) / 1000);
    last = now;
    if (core.autoStep) {
      accumulator += delta;
      while (accumulator >= DT) {
        core.tick();
        accumulator -= DT;
      }
    }
    renderer.draw();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

void main();
