import type { CSSProperties } from "react";
import type { SiteConfig } from "@/features/config/site-config.schema";

export function getFuwariThemeStyle(siteConfig: SiteConfig): CSSProperties {
  const { primaryHue } = siteConfig.theme.fuwari;
  return {
    // 原主题默认蓝色改为深青色，站点自定义的色相保持不变。
    "--fuwari-hue": String(primaryHue === 250 ? 192 : primaryHue),
  } as CSSProperties;
}
