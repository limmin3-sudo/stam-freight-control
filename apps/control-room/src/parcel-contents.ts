import type {ParcelContents} from './flight-types';

// A parcel's resource volume is independent of its physical footprint on a cargo grid.
export function parcelContentScu(contents:ParcelContents|undefined) {
  if (!contents || !Number.isSafeInteger(contents.itemCount) || contents.itemCount <= 0 ||
      !Number.isFinite(contents.scuPerItem) || contents.scuPerItem <= 0 || !Number.isFinite(contents.scu)) return null;
  return contents.scu === contents.itemCount * contents.scuPerItem ? contents.scu : null;
}
