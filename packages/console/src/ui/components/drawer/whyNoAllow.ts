import type { PermissionRequestView } from '@cubo/contract/contract/OfficeSnapshot';

/**
 * Why the office takes no Allow for a request, where it takes none: rules that block were not fully checked, and it
 * cannot be read in full.
 */
export function whyNoAllow(request: PermissionRequestView) {
  // Not read in full comes first: it may be shorter than the card holds, so "too long to show" would not be true of it.
  if (request.partlyUnread && request.review?.unchecked) return 'drawer.unreadDenyOnly';
  // The middle of its text is left out, which the office does only where such rules were not checked.
  return request.detailCutAt === undefined ? undefined : 'drawer.cutDenyOnly';
}
