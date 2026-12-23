export const VALID_BUCKETS = ['0-5', '6-10', '11+'];

/**
 * Maps total runs conceded in an over to its prediction bucket.
 */
export function getBucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/**
 * Scores a fan's predicted bucket against actual runs in the over.
 * 10 points for exact bucket, 3 points for adjacent bucket, 0 otherwise.
 */
export function scorePrediction(predictedBucket, actualRuns) {
  const actualBucket = getBucketForRuns(actualRuns);
  const predictedIdx = VALID_BUCKETS.indexOf(predictedBucket);
  const actualIdx = VALID_BUCKETS.indexOf(actualBucket);

  if (predictedIdx === -1 || actualIdx === -1) {
    return { actualBucket, points: 0 };
  }

  const diff = Math.abs(predictedIdx - actualIdx);
  if (diff === 0) return { actualBucket, points: 10 };
  if (diff === 1) return { actualBucket, points: 3 };
  return { actualBucket, points: 0 };
}
