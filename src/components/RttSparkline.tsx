import React from 'react';

interface RttSparklineProps {
  values: number[];
  color?: string;
  width?: number;
  height?: number;
}

export const RttSparkline: React.FC<RttSparklineProps> = ({
  values,
  color = '#38bdf8',
  width = 84,
  height = 24,
}) => {
  const data = values.length >= 2 ? values : [10, 10];
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = Math.max(1, max - min);
  const pad = 2;

  const points = data
    .map((v, i) => {
      const x = pad + (i / (data.length - 1)) * (width - pad * 2);
      const y = height - pad - ((v - min) / range) * (height - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
};

interface HopGraphProps {
  hops: string[];
  circuitState?: 'CLOSED' | 'HALF_OPEN' | 'OPEN';
}

export const ScionHopGraph: React.FC<HopGraphProps> = ({ hops, circuitState = 'CLOSED' }) => {
  const count = Math.max(1, hops.length);
  const width = 640;
  const height = 88;
  const marginX = 70;
  const stepX = count > 1 ? (width - marginX * 2) / (count - 1) : 0;
  const strokeColor = circuitState === 'OPEN' ? '#f43f5e' : '#38bdf8';

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto max-h-24"
      role="img"
      aria-label={`SCION path with ${hops.length} hops`}
    >
      {hops.slice(0, -1).map((_, idx) => {
        const x1 = marginX + idx * stepX;
        const x2 = marginX + (idx + 1) * stepX;
        return (
          <line
            key={`edge-${idx}`}
            x1={x1}
            y1={36}
            x2={x2}
            y2={36}
            stroke={strokeColor}
            strokeWidth="2"
            strokeDasharray={circuitState === 'OPEN' ? '6 4' : undefined}
            strokeOpacity="0.65"
          />
        );
      })}
      {hops.map((hop, idx) => {
        const x = marginX + idx * stepX;
        const label = hop.includes('(') ? hop.slice(hop.indexOf('(') + 1).replace(')', '') : hop.slice(0, 14);
        const isEnd = idx === 0 || idx === hops.length - 1;
        return (
          <g key={`node-${idx}`}>
            <circle
              cx={x}
              cy={36}
              r={isEnd ? 8 : 6}
              fill="#0B0F17"
              stroke={isEnd ? strokeColor : '#64748b'}
              strokeWidth="2"
            />
            <text
              x={x}
              y={66}
              textAnchor="middle"
              fill="#cbd5e1"
              fontSize="11"
              fontFamily="JetBrains Mono, monospace"
            >
              {label}
            </text>
          </g>
        );
      })}
    </svg>
  );
};
