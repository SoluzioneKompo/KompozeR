/**
 * 3D scene of the unit against a wall. Framework-free: CadScene.vue feeds it
 * data and forwards its events.
 *
 * Units are metres; x runs along the wall, y up, z towards the viewer. Frames
 * are rendered only when something changes.
 */
import {
  AmbientLight,
  Box3,
  BoxGeometry,
  Color,
  DirectionalLight,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  ShadowMaterial,
  Spherical,
  Vector2,
  Vector3,
  WebGLRenderer,
  type BufferGeometry,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Category } from '@/types/cad';
import type { AssemblyGeometry, AssemblyPiece } from '@/utils/cadAssembly';
import { formatCm } from '@/utils/cadFormat';
import { createPlank, createRod, createWoodTexture } from '@/scene/woodPieces';

export interface SceneUnit {
  assembly: AssemblyGeometry;
  category: Category;
  depthMm: number;
}

export interface SceneInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface SceneLabel {
  element: HTMLElement;
  anchor: Vector3;
  /** The label is hidden when these two points get closer than minPx on screen. */
  span: [Vector3, Vector3];
  minPx: number;
  /** Same check on the free width beside a post. */
  beside?: Vector3;
}

const WALL_COLOR = '#f1eeea';
const FLOOR_COLOR = '#d9d3cb';
const JOINT_COLOR = '#6b4a28';
const HIGHLIGHT_COLOR = '#8a6d4f';
/** Large enough for its edges to stay out of sight at any angle. */
const ROOM_SIZE = 600;
const WALL_GAP = 0.01;
const FIELD_OF_VIEW = 28;
/** Smallest volume framed, so that small units keep a believable size. */
const MIN_FRAME_WIDTH = 1.2;
const MIN_FRAME_HEIGHT = 0.95;
/** Height of the outline standing in for a column without shelves. */
const EMPTY_COLUMN_HEIGHT = 0.9;
const MAX_ZOOM_IN = 0.22;
const MAX_ZOOM_OUT = 1.5;
/** Room kept below the unit for the column numbers (px). */
const LABELS_HEIGHT_PX = 40;
const MIN_POST_LABEL_PX = 9;
const MIN_LABEL_WIDTH_PX = 44;
const CLICK_TOLERANCE_PX = 6;
const TRANSITION_MS = 260;
/** Slightly from the left and above, so that depth is visible at first sight. */
const DEFAULT_VIEW = { azimuth: -0.24, polar: 1.43 };

const m = (mm: number): number => mm / 1000;

export class CadScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 400);
  private readonly controls: OrbitControls;
  private readonly raycaster = new Raycaster();
  private readonly light = new DirectionalLight('#fff8ee', 1.9);
  private readonly unitGroup = new Group();
  private readonly highlightGroup = new Group();
  private readonly woodTexture = createWoodTexture();
  private readonly shelfMaterial = new MeshStandardMaterial({ map: this.woodTexture, roughness: 0.72 });
  private readonly postMaterial = new MeshStandardMaterial({ map: this.woodTexture, color: '#f3e3cb', roughness: 0.72 });
  private readonly outlineMaterial = new LineDashedMaterial({ color: HIGHLIGHT_COLOR, dashSize: 0.02, gapSize: 0.018, transparent: true, opacity: 0.6 });
  private readonly jointMaterial = new LineBasicMaterial({ color: JOINT_COLOR, transparent: true, opacity: 0.75 });
  private readonly highlightMaterial = new MeshBasicMaterial({ color: HIGHLIGHT_COLOR, transparent: true, opacity: 0.12, depthWrite: false });
  private readonly highlightEdgeMaterial = new LineBasicMaterial({ color: HIGHLIGHT_COLOR, transparent: true, opacity: 0.5 });
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly onControlsChange = (): void => this.handleControlsChange();

  private unit: SceneUnit | null = null;
  private frame = new Box3(new Vector3(0, 0, 0), new Vector3(MIN_FRAME_WIDTH, MIN_FRAME_HEIGHT, 0.2));
  private columnBoxes: Array<{ index: number; box: Box3 }> = [];
  private labels: SceneLabel[] = [];
  private activeColumnIndex: number | null = null;
  private activeSpineIndex: number | null = null;
  private size = { width: 1, height: 1 };
  private insets: SceneInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  private pendingFrame = 0;
  private transition: { start: number; from: [Vector3, Vector3]; to: [Vector3, Vector3] } | null = null;
  private pressedAt: Vector2 | null = null;

  /** Throws when the browser cannot create a WebGL context. */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly labelLayer: HTMLElement,
    private readonly onSelectColumn: (columnIndex: number) => void,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.scene.background = new Color(WALL_COLOR);
    this.buildRoom();
    this.scene.add(this.unitGroup, this.highlightGroup);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = false;
    this.controls.minAzimuthAngle = -1.1;
    this.controls.maxAzimuthAngle = 1.1;
    this.controls.minPolarAngle = 0.75;
    this.controls.maxPolarAngle = 1.54;
    this.controls.addEventListener('change', this.onControlsChange);

    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('wheel', this.stopTransition, { passive: true });
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  /** `insets` are the sides covered by the page's own controls: the unit is framed in what is left. */
  resize(width: number, height: number, insets: SceneInsets): void {
    if (width === 0 || height === 0) return;
    const zoom = this.zoomRatio();
    this.size = { width, height };
    this.insets = insets;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    const freeCenterX = (insets.left + width - insets.right) / 2;
    const freeCenterY = (insets.top + height - insets.bottom - LABELS_HEIGHT_PX) / 2;
    this.camera.setViewOffset(width, height, width / 2 - freeCenterX, height / 2 - freeCenterY, width, height);
    this.reframe(zoom, false);
  }

  setUnit(unit: SceneUnit | null): void {
    const isFirst = this.unit === null;
    const zoom = isFirst ? 1 : this.zoomRatio();
    this.unit = unit;
    this.clearGroup(this.unitGroup);
    this.labelLayer.replaceChildren();
    this.labels = [];
    this.columnBoxes = [];
    if (unit) this.buildUnit(unit);
    this.updateFrame();
    this.buildHighlight();
    this.reframe(zoom, !isFirst);
  }

  setActive(columnIndex: number | null, spineIndex: number | null): void {
    this.activeColumnIndex = columnIndex;
    this.activeSpineIndex = spineIndex;
    this.buildHighlight();
    this.requestRender();
  }

  zoomIn(): void {
    const target = this.controls.target.clone();
    const active = this.columnBoxes.find(({ index }) => index === this.activeColumnIndex);
    if (active) target.x = active.box.getCenter(new Vector3()).x;
    this.moveTo(target, Math.max(MAX_ZOOM_IN, this.zoomRatio() * 0.7));
  }

  zoomOut(): void {
    const ratio = this.zoomRatio() / 0.7;
    if (ratio >= 1) this.moveTo(this.frameCenter(), Math.min(MAX_ZOOM_OUT, Math.max(1, ratio)));
    else this.moveTo(this.controls.target.clone(), ratio);
  }

  /** Back to the starting view. */
  fit(): void {
    this.moveTo(this.frameCenter(), 1, this.defaultDirection());
  }

  dispose(): void {
    cancelAnimationFrame(this.pendingFrame);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('wheel', this.stopTransition);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.controls.dispose();
    this.clearGroup(this.scene);
    for (const material of [this.shelfMaterial, this.postMaterial, this.outlineMaterial, this.jointMaterial, this.highlightMaterial, this.highlightEdgeMaterial]) {
      material.dispose();
    }
    this.woodTexture.dispose();
    this.light.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  // ── Building ───────────────────────────────────────────────────────────────

  private buildRoom(): void {
    // The wall is the background plus the shadows it catches, so it has no visible end at steep angles.
    const wall = new Mesh(new PlaneGeometry(ROOM_SIZE, ROOM_SIZE), new ShadowMaterial({ color: '#4a3b2a', opacity: 0.3 }));
    wall.receiveShadow = true;
    const floor = new Mesh(new PlaneGeometry(ROOM_SIZE, ROOM_SIZE), new MeshStandardMaterial({ color: FLOOR_COLOR, roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.z = ROOM_SIZE / 2;
    floor.receiveShadow = true;

    this.light.castShadow = true;
    this.light.shadow.mapSize.set(2048, 2048);
    this.light.shadow.radius = 4;
    this.light.shadow.intensity = 0.55;
    this.light.shadow.normalBias = 0.004;
    this.scene.add(wall, floor, new AmbientLight('#ffffff', 1.8), this.light, this.light.target);
  }

  private buildUnit({ assembly, category, depthMm }: SceneUnit): void {
    const depth = m(depthMm);
    assembly.pieces.forEach((piece, index) => {
      if (piece.kind === 'shelf') this.addShelf(piece, depth, index);
      else this.addPost(piece, category, depth, index);
    });
    this.addPostLabels(assembly, depth);

    const height = this.columnHeight(assembly);
    for (const column of assembly.columnLabels) {
      const left = m(column.centerXMm - column.widthMm / 2);
      const right = m(column.centerXMm + column.widthMm / 2);
      const box = new Box3(new Vector3(left, 0, WALL_GAP), new Vector3(right, height, WALL_GAP + depth));
      this.columnBoxes.push({ index: column.index, box });
      if (column.isEmpty) this.unitGroup.add(this.createOutline(box));

      const element = this.createLabel('cad-mark cad-mark--column');
      const width = document.createElement('small');
      width.textContent = formatCm(column.shelfWidthMm);
      element.append(String(column.index + 1), width);
      const front = WALL_GAP + depth;
      this.labels.push({
        element,
        anchor: new Vector3((left + right) / 2, 0, front),
        span: [new Vector3(left, 0, front), new Vector3(right, 0, front)],
        minPx: 14,
      });
    }
  }

  private addShelf(piece: AssemblyPiece, depth: number, seed: number): void {
    const geometry = createPlank(m(piece.widthMm), m(piece.topMm - piece.bottomMm), depth, seed);
    this.addPiece(geometry, this.shelfMaterial, piece, WALL_GAP + depth / 2);
  }

  /** KUBE posts are one panel as deep as the shelf; the other lines have a front and a back post. */
  private addPost(piece: AssemblyPiece, category: Category, depth: number, seed: number): void {
    const width = m(piece.widthMm);
    const height = m(piece.topMm - piece.bottomMm);
    if (height <= 0) return;
    if (category === 'KUBE') {
      this.addPiece(createPlank(width, height, depth, seed), this.postMaterial, piece, WALL_GAP + depth / 2);
      if (piece.isStacked) this.addJoint(piece, depth);
      return;
    }
    for (const [side, z] of [WALL_GAP + width / 2, WALL_GAP + depth - width / 2].entries()) {
      const geometry = category === 'TONDO'
        ? createRod(width, height, seed + side * 0.5)
        : createPlank(width, height, width, seed + side * 0.5);
      this.addPiece(geometry, this.postMaterial, piece, z);
    }
  }

  /** Thin line around the panel where an upright stands on another one. */
  private addJoint(piece: AssemblyPiece, depth: number): void {
    const source = new BoxGeometry(m(piece.widthMm) + 0.001, 0.0005, depth + 0.001);
    const joint = new LineSegments(new EdgesGeometry(source), this.jointMaterial);
    source.dispose();
    joint.position.set(m(piece.xMm + piece.widthMm / 2), m(piece.bottomMm), WALL_GAP + depth / 2);
    this.unitGroup.add(joint);
  }

  private addPiece(geometry: BufferGeometry, material: MeshStandardMaterial, piece: AssemblyPiece, z: number): void {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(m(piece.xMm + piece.widthMm / 2), m((piece.bottomMm + piece.topMm) / 2), z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.unitGroup.add(mesh);
  }

  /** Height of each foot, upright and terminal, to the right of its front edge. */
  private addPostLabels({ pieces, spineLeftXMm, postWidthMm }: AssemblyGeometry, depth: number): void {
    const z = WALL_GAP + depth;
    for (const piece of pieces) {
      if (piece.kind === 'shelf' || piece.topMm <= piece.bottomMm) continue;
      const element = this.createLabel('cad-mark cad-mark--post');
      element.textContent = formatCm(piece.topMm - piece.bottomMm);
      const x = m(piece.xMm + postWidthMm);
      const y = m((piece.bottomMm + piece.topMm) / 2);
      const nextSpineXMm = spineLeftXMm[spineLeftXMm.indexOf(piece.xMm) + 1];
      this.labels.push({
        element,
        anchor: new Vector3(x, y, z),
        span: [new Vector3(x, m(piece.bottomMm), z), new Vector3(x, m(piece.topMm), z)],
        minPx: MIN_POST_LABEL_PX,
        beside: nextSpineXMm == null ? undefined : new Vector3(m(nextSpineXMm), y, z),
      });
    }
  }

  private createLabel(className: string): HTMLElement {
    const element = document.createElement('span');
    element.className = className;
    this.labelLayer.append(element);
    return element;
  }

  private createOutline(box: Box3): LineSegments {
    const size = box.getSize(new Vector3());
    const source = new BoxGeometry(size.x, size.y, size.z);
    const outline = new LineSegments(new EdgesGeometry(source), this.outlineMaterial);
    source.dispose();
    outline.computeLineDistances();
    box.getCenter(outline.position);
    return outline;
  }

  private buildHighlight(): void {
    this.clearGroup(this.highlightGroup);
    const box = this.highlightBox();
    if (!box) return;
    const size = box.getSize(new Vector3());
    const geometry = new BoxGeometry(size.x, size.y, size.z);
    const volume = new Mesh(geometry, this.highlightMaterial);
    const edges = new LineSegments(new EdgesGeometry(geometry), this.highlightEdgeMaterial);
    box.getCenter(volume.position);
    edges.position.copy(volume.position);
    this.highlightGroup.add(volume, edges);
  }

  private highlightBox(): Box3 | null {
    if (!this.unit) return null;
    const { assembly, depthMm } = this.unit;
    const spineXMm = this.activeSpineIndex == null ? undefined : assembly.spineLeftXMm[this.activeSpineIndex];
    if (spineXMm != null) {
      return new Box3(
        new Vector3(m(spineXMm), 0, WALL_GAP),
        new Vector3(m(spineXMm + assembly.postWidthMm), this.columnHeight(assembly), WALL_GAP + m(depthMm)),
      ).expandByVector(new Vector3(0.008, 0, 0.008));
    }
    return this.columnBoxes.find(({ index }) => index === this.activeColumnIndex)?.box ?? null;
  }

  private columnHeight(assembly: AssemblyGeometry): number {
    return Math.max(m(assembly.totalHeightMm), EMPTY_COLUMN_HEIGHT);
  }

  private clearGroup(group: Group | Scene): void {
    group.traverse((object) => {
      if (object instanceof Mesh || object instanceof LineSegments) object.geometry.dispose();
    });
    group.clear();
  }

  // ── Camera ─────────────────────────────────────────────────────────────────

  private updateFrame(): void {
    const width = this.unit ? m(this.unit.assembly.totalWidthMm) : 0;
    const height = this.unit ? m(this.unit.assembly.totalHeightMm) : 0;
    const depth = this.unit ? m(this.unit.depthMm) : 0.2;
    const margin = Math.max(0, MIN_FRAME_WIDTH - width) / 2;
    this.frame.set(
      new Vector3(-margin, 0, 0),
      new Vector3(width + margin, Math.max(height, MIN_FRAME_HEIGHT), WALL_GAP + depth),
    );

    const center = this.frameCenter();
    const reach = this.frame.getSize(new Vector3()).length() / 2 + 0.3;
    this.light.target.position.copy(center);
    this.light.position.copy(center).add(new Vector3(-0.45, 0.75, 1).multiplyScalar(reach * 2));
    Object.assign(this.light.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.05, far: reach * 6 });
    this.light.shadow.camera.updateProjectionMatrix();
  }

  private frameCenter(): Vector3 {
    return this.frame.getCenter(new Vector3());
  }

  private defaultDirection(): Vector3 {
    return new Vector3().setFromSpherical(new Spherical(1, DEFAULT_VIEW.polar, DEFAULT_VIEW.azimuth));
  }

  private currentDirection(): Vector3 {
    const offset = this.camera.position.clone().sub(this.controls.target);
    return offset.lengthSq() > 0 ? offset.normalize() : this.defaultDirection();
  }

  /** Distance from the centre at which the whole frame fits the free area, seen from `direction`. */
  private fitDistance(direction: Vector3): number {
    const { width, height } = this.size;
    const freeWidth = Math.max(40, width - this.insets.left - this.insets.right);
    const freeHeight = Math.max(40, height - this.insets.top - this.insets.bottom - LABELS_HEIGHT_PX);
    const focal = height / (2 * Math.tan((FIELD_OF_VIEW * Math.PI) / 360));
    const right = new Vector3(0, 1, 0).cross(direction).normalize();
    const up = direction.clone().cross(right);
    const center = this.frameCenter();
    let distance = 0;
    for (const x of [this.frame.min.x, this.frame.max.x]) {
      for (const y of [this.frame.min.y, this.frame.max.y]) {
        for (const z of [this.frame.min.z, this.frame.max.z]) {
          const corner = new Vector3(x, y, z).sub(center);
          const towardsCamera = corner.dot(direction);
          distance = Math.max(
            distance,
            towardsCamera + (Math.abs(corner.dot(right)) * focal * 2) / freeWidth,
            towardsCamera + (Math.abs(corner.dot(up)) * focal * 2) / freeHeight,
          );
        }
      }
    }
    return distance;
  }

  /** 1 when the unit fills the free area, smaller when closer. */
  private zoomRatio(): number {
    const [target, position] = this.transition?.to ?? [this.controls.target, this.camera.position];
    const distance = position.distanceTo(target);
    return distance > 0 ? distance / this.fitDistance(position.clone().sub(target).normalize()) : 1;
  }

  /** Keeps the user's angle and zoom while the unit or the window changes. */
  private reframe(zoom: number, animated: boolean): void {
    const target = zoom >= 0.99 ? this.frameCenter() : this.clampToFrame(this.controls.target.clone());
    this.moveTo(target, zoom, undefined, animated);
  }

  private moveTo(target: Vector3, zoom: number, direction = this.currentDirection(), animated = true): void {
    const fitDistance = this.fitDistance(direction);
    this.controls.minDistance = fitDistance * MAX_ZOOM_IN * 0.95;
    this.controls.maxDistance = fitDistance * MAX_ZOOM_OUT * 1.05;
    const position = target.clone().addScaledVector(direction, fitDistance * zoom);
    if (!animated || this.reducedMotion) {
      this.transition = null;
      this.placeCamera(target, position);
      return;
    }
    this.transition = {
      start: performance.now(),
      from: [this.controls.target.clone(), this.camera.position.clone()],
      to: [target, position],
    };
    this.requestRender();
  }

  private placeCamera(target: Vector3, position: Vector3): void {
    this.controls.target.copy(target);
    this.camera.position.copy(position);
    this.camera.lookAt(target);
    this.requestRender();
  }

  private clampToFrame(point: Vector3): Vector3 {
    return point.clamp(this.frame.min, this.frame.max);
  }

  private handleControlsChange(): void {
    const { target } = this.controls;
    const clamped = this.clampToFrame(target.clone());
    this.camera.position.add(clamped.clone().sub(target));
    target.copy(clamped);
    this.requestRender();
  }

  // ── Pointer ────────────────────────────────────────────────────────────────

  private readonly stopTransition = (): void => {
    this.transition = null;
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    this.stopTransition();
    this.pressedAt = event.isPrimary ? new Vector2(event.clientX, event.clientY) : null;
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    const pressedAt = this.pressedAt;
    this.pressedAt = null;
    if (!pressedAt || pressedAt.distanceTo(new Vector2(event.clientX, event.clientY)) > CLICK_TOLERANCE_PX) return;
    const columnIndex = this.columnAt(event);
    if (columnIndex != null) this.onSelectColumn(columnIndex);
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse' || event.buttons !== 0) return;
    this.canvas.style.cursor = this.columnAt(event) == null ? 'grab' : 'pointer';
  };

  private columnAt(event: PointerEvent): number | null {
    const rect = this.canvas.getBoundingClientRect();
    const pointer = new Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((event.clientY - rect.top) / rect.height) * 2,
    );
    this.raycaster.setFromCamera(pointer, this.camera);
    let nearest: { index: number; distance: number } | null = null;
    for (const { index, box } of this.columnBoxes) {
      const hit = this.raycaster.ray.intersectBox(box, new Vector3());
      const distance = hit?.distanceTo(this.camera.position);
      if (distance != null && (!nearest || distance < nearest.distance)) nearest = { index, distance };
    }
    return nearest?.index ?? null;
  }

  /** three.js rebuilds its resources by itself, but nothing asks for a new frame. */
  private readonly handleContextRestored = (): void => this.requestRender();

  // ── Rendering ──────────────────────────────────────────────────────────────

  private requestRender(): void {
    if (this.pendingFrame === 0) this.pendingFrame = requestAnimationFrame(this.render);
  }

  private readonly render = (now: number): void => {
    this.pendingFrame = 0;
    if (this.transition) {
      const { start, from, to } = this.transition;
      const progress = Math.min(1, Math.max(0, (now - start) / TRANSITION_MS));
      const eased = 1 - (1 - progress) ** 3;
      if (progress === 1) this.transition = null;
      this.placeCamera(from[0].clone().lerp(to[0], eased), from[1].clone().lerp(to[1], eased));
      if (progress === 1) {
        cancelAnimationFrame(this.pendingFrame);
        this.pendingFrame = 0;
      }
    }
    this.camera.updateMatrixWorld();
    this.renderer.render(this.scene, this.camera);
    this.placeLabels();
  };

  private toScreen(point: Vector3): Vector2 {
    const projected = point.clone().project(this.camera);
    return new Vector2(((projected.x + 1) / 2) * this.size.width, ((1 - projected.y) / 2) * this.size.height);
  }

  private placeLabels(): void {
    for (const { element, anchor, span, minPx, beside } of this.labels) {
      const position = this.toScreen(anchor);
      const isVisible =
        this.toScreen(span[0]).distanceTo(this.toScreen(span[1])) >= minPx &&
        (!beside || this.toScreen(beside).x - position.x >= MIN_LABEL_WIDTH_PX);
      element.style.visibility = isVisible ? 'visible' : 'hidden';
      element.style.transform = `translate(${position.x.toFixed(1)}px, ${position.y.toFixed(1)}px)`;
    }
  }
}
