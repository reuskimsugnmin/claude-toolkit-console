import type { CatalogConfig } from "@ctk/core";
import type { HomeContext } from "@ctk/probe";
import { readCatalogConfig } from "@ctk/sync";
import { readLocalConfig } from "./local-config.js";
import { CatalogNotInitializedError } from "./commands/scan.js";

/**
 * 로컬 설정(`~/.config/ctk/config.json`)과 카탈로그 설정(`<catalog>/ctk.config.json`)이 **둘 다** 있어야 하는 명령의
 * 단일 관문. 둘 중 하나라도 없으면 `ctk init` 처방으로 끝낸다. 쓰기가 일어나는 호출(machine id 생성·락)보다 **앞에서**
 * 부른다 — 판정할 수 없는 상태에서 환경을 먼저 바꾸지 않는다. 쓰는 곳: `web`·`usage`·`measure`. `gen`·`verify seal`은
 * 같은 순서(설정 확인 → 쓰기)를 각자 지킨다(봉인 인접 경로라 옮기지 않았다). 카탈로그 없이도 도는 `verify ac3`(기본값 폴백)와
 * 설정을 만드는 `init`은 이 관문을 쓰지 않는다.
 */
export function readInitializedCatalog(home: HomeContext): { catalogPath: string; catalogConfig: CatalogConfig } {
  const localConfig = readLocalConfig(home);
  if (localConfig === null) throw new CatalogNotInitializedError();
  const catalogConfig = readCatalogConfig(localConfig.catalog_path);
  if (catalogConfig === null) throw new CatalogNotInitializedError();
  return { catalogPath: localConfig.catalog_path, catalogConfig };
}
