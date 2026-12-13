import sharp from 'sharp';
import { dirname, join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type Human from '@vladmandic/human';

let poseModel: Promise<Human> | undefined;

async function loadPoseModel() {
  const dist = dirname(require.resolve('@vladmandic/human'));
  const { Human: WasmHuman } = require(join(dist, 'human.node-wasm.js')) as { Human: typeof Human };
  const human = new WasmHuman({
    backend: 'wasm',
    wasmPath: join(dirname(require.resolve('@tensorflow/tfjs-backend-wasm')), '/'),
    modelBasePath: pathToFileURL(join(dist, '../models/')).href,
    body: { enabled: true },
    face: { enabled: false },
    hand: { enabled: false },
    object: { enabled: false },
    gesture: { enabled: false },
    filter: { enabled: false },
  });
  // The WASM build uses TFJS HTTP loaders by default, including for file URLs.
  // Load the bundled MoveNet graph and weights without a network request.
  const model = pathToFileURL(join(dist, '../models/movenet-lightning.json')).href;
  human.tf.io.registerLoadRouter((url: string | string[]) => {
    if (url !== model) return null;
    return { load: async () => {
      const { weightsManifest, ...graph } = JSON.parse(await readFile(fileURLToPath(model), 'utf8'));
      const buffers = await Promise.all(weightsManifest.flatMap((group: { paths: string[] }) =>
        group.paths.map(path => readFile(fileURLToPath(new URL(path, model))))));
      const bytes = Buffer.concat(buffers);
      return { ...graph,
        weightSpecs: weightsManifest.flatMap((group: { weights: unknown[] }) => group.weights),
        weightData: Uint8Array.from(bytes).buffer,
      };
    } };
  });
  await human.load();
  return human;
}

/** A local pose check; it does not infer identity, measurements, or gender. */
export async function validateHumanImage(imageBuffer: Buffer, fullBody = false) {
  poseModel ??= loadPoseModel().catch(error => {
    poseModel = undefined;
    throw error;
  });
  const human = await poseModel;
  const { data, info } = await sharp(imageBuffer).resize(384, 384, { fit: 'inside' })
    .removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const tensor = human.tf.tensor3d(new Uint8Array(data), [info.height, info.width, 3], 'int32');
  try {
    const result = await human.detect(tensor);
    const [person] = result.body;
    if (!person || result.body.length !== 1) return { isValid: false, reason: 'Use a photo of one person.' };
    const visible = (part: string) => person.keypoints.some(point => point.part === part && (point.score ?? 0) >= 0.25);
    if (!visible('leftShoulder') || !visible('rightShoulder')) {
      return { isValid: false, reason: 'Make sure both shoulders are visible.' };
    }
    if (fullBody && !['leftHip', 'rightHip', 'leftKnee', 'rightKnee', 'leftAnkle', 'rightAnkle'].every(visible)) {
      return { isValid: false, reason: 'Upload a full-body photo with both legs and feet visible, or try one top.' };
    }
    return { isValid: true };
  } finally {
    tensor.dispose();
  }
}

/**
 * Simpler validation using image analysis (no ML model required)
 * Checks basic image properties that suggest a photo of a person
 */
export async function validateHumanImageSimple(imageBuffer: Buffer): Promise<{
  isValid: boolean;
  reason?: string;
  stats?: any;
}> {
  try {
    const metadata = await sharp(imageBuffer).metadata();
    const stats = await sharp(imageBuffer).stats();

    // Basic validation checks
    const checks = {
      hasValidDimensions: (metadata.width || 0) >= 200 && (metadata.height || 0) >= 200,
      hasGoodAspectRatio: false,
      hasVariedColors: false,
    };

    // Check aspect ratio (typical portrait/person photos)
    if (metadata.width && metadata.height) {
      const aspectRatio = metadata.width / metadata.height;
      checks.hasGoodAspectRatio = aspectRatio >= 0.5 && aspectRatio <= 2.0;
    }

    // Check color variance (real photos have varied colors)
    const channels = stats.channels;
    if (channels && channels.length >= 3) {
      const avgStdDev = channels.reduce((sum, ch) => sum + ch.stdev, 0) / channels.length;
      checks.hasVariedColors = avgStdDev > 20; // Sufficient color variance
    }

    const isValid = Object.values(checks).every((check) => check === true);

    if (!isValid) {
      const failedChecks = Object.entries(checks)
        .filter(([_, passed]) => !passed)
        .map(([check]) => check);

      return {
        isValid: false,
        reason: `Image validation failed: ${failedChecks.join(', ')}`,
        stats: {
          width: metadata.width,
          height: metadata.height,
          format: metadata.format,
          checks,
        },
      };
    }

    return {
      isValid: true,
      stats: {
        width: metadata.width,
        height: metadata.height,
        format: metadata.format,
        checks,
      },
    };
  } catch (error) {
    console.error('Error in simple image validation:', error);
    throw error;
  }
}
