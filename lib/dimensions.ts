import type { DimensionKey } from "@/lib/types";

export const DIMENSIONS: { key: DimensionKey; label: string }[] = [
  { key: "business", label: "业务理解" },
  { key: "tech", label: "技术选型" },
  { key: "difficulty", label: "难点攻坚" },
  { key: "quantification", label: "量化结果" },
  { key: "reflection", label: "失败复盘" },
  { key: "transferability", label: "可迁移性" },
  { key: "depth", label: "追问纵深" },
];
