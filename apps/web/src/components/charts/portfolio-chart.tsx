"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { PortfolioHistoryPoint } from "@/lib/types/ui";
import { formatUsd } from "@/lib/utils";

export function PortfolioChart({ data }: { data: PortfolioHistoryPoint[] }) {
  return (
    <div
      className="h-56 w-full"
      role="img"
      aria-label="Portfolio value history chart in USD (Demo Data)"
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={data}
          margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
        >
          <defs>
            <linearGradient id="mandatePortfolioFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="var(--accent-brand)" stopOpacity={0.18} />
              <stop offset="95%" stopColor="var(--accent-brand)" stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid
            strokeDasharray="2 4"
            vertical={false}
            stroke="var(--border-subtle)"
          />
          <XAxis
            dataKey="date"
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 11, fill: "var(--text-muted)" }}
            dy={6}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            width={62}
            domain={["dataMin - 4000", "dataMax + 3000"]}
            tick={{ fontSize: 11, fill: "var(--text-muted)" }}
            tickFormatter={(v: number) => `$${(v / 1000).toFixed(0)}k`}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--surface-elevated)",
              borderColor: "var(--border-strong)",
              borderRadius: "6px",
              fontSize: "12px",
              color: "var(--text-primary)",
            }}
            formatter={(value, name) => {
              const numeric = typeof value === "number" ? value : Number(value);
              const label =
                name === "totalUsd"
                  ? "Total Portfolio (Demo)"
                  : "Vault Free Capital (Demo)";
              return [formatUsd(numeric), label];
            }}
          />
          <Area
            type="monotone"
            dataKey="totalUsd"
            stroke="var(--accent-brand)"
            strokeWidth={1.75}
            fill="url(#mandatePortfolioFill)"
            dot={false}
            activeDot={{ r: 3.5, strokeWidth: 0 }}
          />
          <Area
            type="monotone"
            dataKey="vaultFreeUsd"
            stroke="var(--text-muted)"
            strokeWidth={1.25}
            strokeDasharray="3 3"
            fill="none"
            dot={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
