import type { CafeBranch, CafePhotoSummary } from '../../api/client.ts';
import { catalogueCuration, type CatalogueCurationEntry } from '../../data/catalogue-curation.ts';

export type CurationAction = CatalogueCurationEntry['action'];

export type CatalogueCuration = CatalogueCurationEntry;

export type CuratedCafeBranch = CafeBranch & {
  curation?: CatalogueCuration;
};

export const isCatalogueCurationEnabled = process.env.EXPO_PUBLIC_CATALOGUE_CURATION_ENABLED !== 'false';

const irrelevantMetadata = /\b(?:tea\s+(?:stall|shop|point|corner|center|centre|house)|chai\s+(?:stall|shop|point|corner|tapri)|juice\s+(?:shop|point|corner|center|centre)|roadside\s+(?:kiosk|stall)|kiosk|paan\s+shop|pan\s+shop)\b/i;
const relevantMetadata = /\b(?:cafe|caf[eé]|coffee|bistro|brew(?:s|ery)?|espresso|roastery|brunch)\b/i;

function branchText(branch: CafeBranch): string {
  return [branch.cafe.name, branch.branchName, branch.address, branch.area, ...branch.amenities]
    .filter(Boolean)
    .join(' ');
}

function metadataFallback(branch: CafeBranch): CatalogueCuration {
  const text = branchText(branch);
  if (irrelevantMetadata.test(text) && !relevantMetadata.test(text)) {
    return { action: 'hide_reversible', rankScore: 0, coverImageUrl: null };
  }
  if (relevantMetadata.test(text)) {
    return { action: 'prioritize', rankScore: 1, coverImageUrl: null };
  }
  return { action: 'retain_lower', rankScore: 0, coverImageUrl: null };
}

export function getCatalogueCuration(branch: CafeBranch): CatalogueCuration {
  return catalogueCuration[branch.id] ?? metadataFallback(branch);
}

function selectCover(branch: CafeBranch, coverImageUrl: string | null): CafePhotoSummary | null {
  const manualCover = branch.moderation?.coverImageUrl;
  if (manualCover) return branch.photos.find((photo) => photo.imageUrl === manualCover) ?? branch.primaryPhoto ?? null;
  if (!coverImageUrl) return branch.primaryPhoto ?? null;
  return branch.photos.find((photo) => photo.imageUrl === coverImageUrl) ?? branch.primaryPhoto ?? null;
}

export function applyCatalogueCuration(
  branches: readonly CafeBranch[],
  options: { enabled?: boolean; hideFromDiscover?: boolean } = {}
): CuratedCafeBranch[] {
  const enabled = options.enabled ?? isCatalogueCurationEnabled;
  if (!enabled) return branches.map((branch) => ({ ...branch }));

  return branches
    .map((branch) => {
      const curation = getCatalogueCuration(branch);
      return {
        ...branch,
        // The original photo array is copied, never removed or rewritten.
        photos: [...branch.photos],
        primaryPhoto: selectCover(branch, curation.coverImageUrl),
        curation,
      };
    })
    .filter((branch) => !options.hideFromDiscover || branch.curation?.action !== 'hide_reversible');
}
