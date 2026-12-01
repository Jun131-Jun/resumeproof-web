"use client";

import {
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
} from "recharts";
import { DIMENSIONS } from "@/lib/dimensions";
import type { ProjectEvaluation } from "@/lib/types";

export default function DimensionRadar({
  scores,
}: {
  scores: ProjectEvaluation["scores"];
}) {
  const data = DIMENSIONS.map((dimension) => ({
    dimension: dimension.label,
    score: scores?.[dimension.key] ?? 0,
    fullMark: 5,
  }));

  return (
    <div className="h-48 w-full min-w-0 overflow-hidden sm:h-56">
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart data={data} outerRadius="70%">
          <PolarGrid stroke="#e2e8f0" />
          <PolarAngleAxis
            dataKey="dimension"
            tick={{ fill: "#64748b", fontSize: 10 }}
          />
          <Radar
            dataKey="score"
            stroke="#059669"
            fill="#10b981"
            fillOpacity={0.22}
            strokeWidth={2}
            dot={{ r: 2.5, fill: "#059669" }}
          />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
}
