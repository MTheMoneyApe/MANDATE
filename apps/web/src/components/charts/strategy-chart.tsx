"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { OracleObservationPoint } from "@/lib/types/ui";

export function StrategyChart({
  data,
  pairLabel,
}: {
  data: OracleObservationPoint[];
  pairLabel: string;
}) {
  return (
    <div
      className="h-60 w-full"
      role="img"
      aria-label={`Oracle price observations and illustrative reference bands for ${pairLabel} (Demo Data)`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid
            strokeDasharray="2 4"
            vertical={false}
            stroke="var(--border-subtle)"
          />
          <XAxis
            dataKey="time"
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 11, fill: "var(--text-muted)" }}
            dy={6}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            width={52}
            domain={["auto", "auto"]}
            tick={{ fontSize: 11, fill: "var(--text-muted)" }}
            tickFormatter={(v: number) => v.toFixed(3)}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--surface-elevated)",
              borderColor: "var(--border-strong)",
              borderRadius: "6px",
              fontSize: "12px",
              color: "var(--text-primary)",
            }}
          />
          <Line
            type="monotone"
            dataKey="upperBand"
            name="Upper Ref. Band"
            stroke="var(--text-muted)"
            strokeWidth={1}
            strokeDasharray="4 4"
            dot={false}
          />
          <Line
            type="monotone"
            dataKey="lowerBand"
            name="Lower Ref. Band"
            stroke="var(--text-muted)"
            strokeWidth={1}
            strokeDasharray="4 4"
            dot={false}
          />
          <Line
            type="monotone"
            dataKey="price"
            name={`${pairLabel} Oracle (Demo)`}
            stroke="var(--accent-brand)"
            strokeWidth={2}
            dot={{ r: 2.5, fill: "var(--accent-brand)" }}
            activeDot={{ r: 4 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
