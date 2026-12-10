import type { CafeBranch, CafeDetailResponse } from '../../api/client';

type GetCafe = (id: string) => Promise<CafeDetailResponse>;
type SavedCafeResult = { cafe: CafeBranch; id: string } | { error: unknown; id: string };

type SavedCafeResolution = {
  cafes: CafeBranch[];
  failedIds: string[];
  unresolvedIds: string[];
};

export async function resolveSavedCafes(ids: readonly string[], getCafe: GetCafe): Promise<SavedCafeResolution> {
  const results: SavedCafeResult[] = await Promise.all(
    ids.map(async (id) => {
      try {
        return { cafe: (await getCafe(id)).data, id };
      } catch (error) {
        return { error, id };
      }
    })
  );

  return {
    cafes: results.flatMap((result) => ('cafe' in result ? result.cafe : [])),
    failedIds: results.flatMap((result) =>
      'error' in result && !isNotFoundError(result.error) ? result.id : []
    ),
    unresolvedIds: results.flatMap((result) => ('error' in result && isNotFoundError(result.error) ? result.id : [])),
  };
}

function isNotFoundError(error: unknown): error is { status: number } {
  return typeof error === 'object' && error !== null && 'status' in error && error.status === 404;
}
