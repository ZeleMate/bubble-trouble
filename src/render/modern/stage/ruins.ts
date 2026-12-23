import { BufferGeometry, Mesh } from "three";
import {
  planCathedralEnvironment,
  type PlannedColumn3d,
} from "../environmentPlanner.js";
import type { ReefDetail } from "../reefGeometry.js";
import {
  createArchesGeometry,
  createColumnBaseGeometry,
  createColumnCapitalGeometry,
  createColumnShaftGeometry,
  createColumnStumpGeometry,
  createTerraceGeometry,
  getRuinArchitecture,
  type RuinArchitecture,
} from "../ruinGeometry.js";
import { InstanceBatch } from "./instanceBatch.js";
import type { Stage, StageLook, StageView } from "./stage.js";

const MAX_COLUMNS = 32;
/** Balanced quality only shows ruins up to this far from the middle of the Arena. */
const NEAR = 18.5;

/** The sunken temple around the Arena: its terrace, columns and arches. */
export class Ruins implements StageView {
  private readonly terrace: InstanceBatch;
  private readonly bases: InstanceBatch;
  private readonly shafts: InstanceBatch;
  private readonly capitals: InstanceBatch;
  private readonly stumps: InstanceBatch;
  private readonly arches: Mesh;
  /** What the columns are built for. */
  private built: {
    readonly architecture: RuinArchitecture;
    readonly isHigh: boolean;
  } | null = null;

  constructor({ scene, materials }: Stage) {
    this.terrace = new InstanceBatch(scene, {
      name: "cathedral_temple_plinth",
      geometry: createTerraceGeometry(),
      material: materials.reefSolid,
      max: 1,
      tinted: true,
      receiveShadow: true,
    });
    const columnPart = (name: string): InstanceBatch =>
      new InstanceBatch(scene, {
        name,
        geometry: new BufferGeometry(),
        material: materials.reefSolid,
        max: MAX_COLUMNS,
        tinted: true,
        receiveShadow: true,
        hideWhenEmpty: true,
      });
    this.bases = columnPart("instanced_column_bases");
    this.shafts = columnPart("instanced_cathedral_columns");
    this.capitals = columnPart("instanced_column_capitals");
    this.stumps = columnPart("instanced_column_stumps");
    this.arches = new Mesh(new BufferGeometry(), materials.reefSolid);
    this.arches.name = "cathedral_arches";
    this.arches.frustumCulled = false;
    scene.add(this.arches);
  }

  dress({ palette, isHigh }: StageLook): void {
    const color = palette.colonnadeColor;
    const architecture = getRuinArchitecture(palette.theme);
    this.buildColumns(architecture, isHigh);
    this.terrace.fill([{ x: 0, y: 0, z: 0, color }], (at) => at);
    this.terrace.mesh.castShadow = isHigh;

    const { columns, arches } = planCathedralEnvironment(palette.theme);
    const isShown = ({ x, z }: { readonly x: number; readonly z: number }) =>
      isHigh || Math.hypot(x, z) <= NEAR;
    this.placeColumns(columns.filter(isShown).slice(0, MAX_COLUMNS), color);
    this.arches.geometry.dispose();
    this.arches.geometry = createArchesGeometry(
      arches.filter(isShown),
      color,
      architecture,
    );
  }

  private buildColumns(architecture: RuinArchitecture, isHigh: boolean): void {
    if (
      this.built?.architecture === architecture &&
      this.built.isHigh === isHigh
    ) {
      return;
    }
    this.built = { architecture, isHigh };
    const detail: ReefDetail = isHigh ? "full" : "light";
    this.bases.setGeometry(createColumnBaseGeometry(detail, architecture));
    this.shafts.setGeometry(createColumnShaftGeometry(detail, architecture));
    this.capitals.setGeometry(
      createColumnCapitalGeometry(detail, architecture),
    );
    this.stumps.setGeometry(createColumnStumpGeometry(detail, architecture));
  }

  /** A column stands on its base. A broken one ends in a stump instead of a capital. */
  private placeColumns(
    columns: readonly PlannedColumn3d[],
    color: string,
  ): void {
    const part =
      (
        height: (column: PlannedColumn3d) => number,
        length: (column: PlannedColumn3d) => number,
      ) =>
      (column: PlannedColumn3d) => ({
        x: column.x,
        y: column.yBase + height(column),
        z: column.z,
        yaw: column.yaw,
        scale: [column.radius, length(column), column.radius] as const,
        color,
      });
    const foot = ({ radius }: PlannedColumn3d): number => radius;
    const top = part(({ height }) => height, foot);
    this.bases.fill(
      columns,
      part(() => 0, foot),
    );
    this.shafts.fill(
      columns,
      part(foot, ({ height, radius }) => height - radius),
    );
    this.capitals.fill(
      columns.filter(({ isBroken }) => !isBroken),
      top,
    );
    this.stumps.fill(
      columns.filter(({ isBroken }) => isBroken),
      top,
    );
  }
}
