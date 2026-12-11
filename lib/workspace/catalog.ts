import "server-only";

import { getCurrentUser } from "../current-member.ts";
import { getSheetsConnection } from "../sheets/connection.ts";
import { loadWorkspaceCatalog } from "./catalog-core.ts";

export { CATALOG_KINDS, CATALOG_LABELS, selectCatalogRows, catalogDisplayValue, contactStopLabel } from "./catalog-core.ts";
export type { CatalogKind, CatalogFailure, CatalogResult, CatalogRow, WorkspaceCatalog } from "./catalog-core.ts";

export function getWorkspaceCatalog(headers: Headers) {
  return loadWorkspaceCatalog(headers, { getCurrentUser, getConnection: getSheetsConnection });
}
