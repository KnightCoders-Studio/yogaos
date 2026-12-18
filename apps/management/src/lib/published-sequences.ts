import { getApiClient } from '@yogaos/api-client';

export type PublishedSequenceVersion = {
  sequenceId: string;
  title: string;
  versionId: string;
  versionNumber: number;
  durationSeconds: number;
};

export async function loadPublishedSequenceVersions(
  client: ReturnType<typeof getApiClient>,
): Promise<PublishedSequenceVersion[]> {
  const result = await client.getSequencesV2('');
  const sequences: Array<{ id: string }> = result.data ?? [];
  const details = await Promise.all(sequences.map(sequence => client.getSequenceV2(sequence.id)));

  return details.flatMap(result => {
    const sequence = result.data;
    return (sequence.versions ?? [])
      .filter((version: { status: string; publishedAt?: string | null }) =>
        version.status === 'PUBLISHED' && Boolean(version.publishedAt),
      )
      .map((version: { id: string; versionNumber: number; totalEstimatedDurationSecs: number }) => ({
        sequenceId: sequence.id as string,
        title: sequence.title as string,
        versionId: version.id,
        versionNumber: version.versionNumber,
        durationSeconds: version.totalEstimatedDurationSecs,
      }));
  }).sort((a, b) => a.title.localeCompare(b.title) || b.versionNumber - a.versionNumber);
}
