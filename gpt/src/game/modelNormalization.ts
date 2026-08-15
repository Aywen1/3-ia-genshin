import {
  AnimationGroup,
  Matrix,
  TransformNode,
  Vector3
} from "@babylonjs/core";

export type ModelSizeAxis = "x" | "y" | "z" | "max";

export interface ModelNormalization {
  axis: ModelSizeAxis;
  targetSize: number;
  yaw?: number;
  groundInset?: number;
}

export interface ModelHierarchyBounds {
  minimum: Vector3;
  maximum: Vector3;
}

export interface RootMotionStabilization {
  targetPattern?: RegExp;
  maxVerticalDelta?: number;
}

/**
 * Measures the hierarchy in visual-root local space. Imported Meshy roots may
 * carry unit conversion transforms, so reading mesh-local bounds directly is
 * not sufficient.
 */
export function measureModelHierarchy(
  visualRoot: TransformNode
): ModelHierarchyBounds | undefined {
  visualRoot.computeWorldMatrix(true);
  const inverseRoot = Matrix.Invert(visualRoot.getWorldMatrix());
  const minimum = new Vector3(
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY
  );
  const maximum = new Vector3(
    Number.NEGATIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.NEGATIVE_INFINITY
  );

  visualRoot.getChildMeshes(false).forEach((mesh) => {
    mesh.computeWorldMatrix(true);
    mesh.getBoundingInfo().boundingBox.vectorsWorld.forEach((corner) => {
      const local = Vector3.TransformCoordinates(corner, inverseRoot);
      minimum.minimizeInPlace(local);
      maximum.maximizeInPlace(local);
    });
  });

  if (!Number.isFinite(minimum.x) || !Number.isFinite(maximum.x)) {
    return undefined;
  }
  return { minimum, maximum };
}

/**
 * Meshy exports are consistently centered, but their authoring units and
 * dominant dimensions differ per generation. This keeps placement data in
 * metres while preserving the generated model's proportions.
 */
export function normalizeModelHierarchy(
  visualRoot: TransformNode,
  normalization: ModelNormalization
): number {
  const bounds = measureModelHierarchy(visualRoot);
  if (!bounds) return 1;
  const { minimum, maximum } = bounds;

  const size = maximum.subtract(minimum);
  const measured =
    normalization.axis === "x"
      ? size.x
      : normalization.axis === "y"
        ? size.y
        : normalization.axis === "z"
          ? size.z
          : Math.max(size.x, size.y, size.z);
  const scale = normalization.targetSize / Math.max(0.00001, measured);
  const yaw = normalization.yaw ?? 0;
  const center = minimum.add(maximum).scale(0.5);
  const rotatedCenter = Vector3.TransformCoordinates(
    new Vector3(center.x, 0, center.z),
    Matrix.RotationY(yaw)
  );

  visualRoot.scaling.setAll(scale);
  visualRoot.rotation.y = yaw;
  visualRoot.position.set(
    -rotatedCenter.x * scale,
    -minimum.y * scale - (normalization.groundInset ?? 0),
    -rotatedCenter.z * scale
  );
  visualRoot.computeWorldMatrix(true);
  return scale;
}

/**
 * Moves an identity-oriented visual wrapper so its measured base is at local
 * y=0 while leaving the gameplay root untouched.
 */
export function groundModelHierarchy(
  visualRoot: TransformNode,
  groundInset = 0
): number {
  const bounds = measureModelHierarchy(visualRoot);
  if (!bounds) return 0;
  const offset = -bounds.minimum.y - groundInset;
  visualRoot.position.y += offset;
  visualRoot.computeWorldMatrix(true);
  return offset;
}

/**
 * Meshy clips store absolute Hips translations. A clip authored from another
 * export can otherwise shift the complete skin below the logical ground or
 * metres away from its controller. Rebase the track to the target rig's bind
 * position, lock horizontal root motion and retain only bounded vertical pose
 * motion.
 */
export function stabilizeAnimationRootMotion(
  group: AnimationGroup,
  options: RootMotionStabilization = {}
): number {
  const targetPattern = options.targetPattern ?? /Hips$/i;
  const maxVerticalDelta = Math.max(0, options.maxVerticalDelta ?? 0);
  let stabilized = 0;

  group.targetedAnimations.forEach((targeted) => {
    const target = targeted.target as { name?: string; position?: Vector3 };
    targetPattern.lastIndex = 0;
    const targetMatches = Boolean(target.name && targetPattern.test(target.name));
    targetPattern.lastIndex = 0;
    if (
      !targetMatches ||
      targeted.animation.targetPropertyPath.at(-1) !== "position" ||
      !(target.position instanceof Vector3)
    ) {
      return;
    }
    const keys = targeted.animation.getKeys();
    const first = keys.find((key) => key.value instanceof Vector3)?.value;
    if (!(first instanceof Vector3)) return;
    const rest = target.position.clone();
    const clampVertical = (value: number): number =>
      Math.max(-maxVerticalDelta, Math.min(maxVerticalDelta, value));
    targeted.animation.setKeys(
      keys.map((key) => {
        if (!(key.value instanceof Vector3)) return key;
        return {
          ...key,
          value: new Vector3(
            rest.x,
            rest.y + clampVertical(key.value.y - first.y),
            rest.z
          ),
          inTangent:
            key.inTangent instanceof Vector3
              ? new Vector3(0, clampVertical(key.inTangent.y), 0)
              : key.inTangent,
          outTangent:
            key.outTangent instanceof Vector3
              ? new Vector3(0, clampVertical(key.outTangent.y), 0)
              : key.outTangent
        };
      })
    );
    stabilized += 1;
  });
  return stabilized;
}
