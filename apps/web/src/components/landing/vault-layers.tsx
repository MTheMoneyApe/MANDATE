// Axonometric plates separate the policy, execution and custody layers.
export function VaultLayers() {
  return (
    <svg
      viewBox="0 0 500 460"
      aria-hidden="true"
      className="mx-auto w-full max-w-[440px]"
    >
      <defs>
        <linearGradient id="glass" x2="1" y2="1">
          <stop stopColor="#52E5B2" stopOpacity=".35" />
          <stop offset=".46" stopColor="#15323a" stopOpacity=".94" />
          <stop offset="1" stopColor="#0F131C" />
        </linearGradient>
        <linearGradient id="rim">
          <stop stopColor="#52E5B2" />
          <stop offset=".45" stopColor="#27675e" />
          <stop offset=".5" stopColor="#bcffe8" />
          <stop offset="1" stopColor="#52E5B2" />
        </linearGradient>
        <radialGradient id="halo">
          <stop stopColor="#52E5B2" stopOpacity=".19" />
          <stop offset="1" stopColor="#52E5B2" stopOpacity="0" />
        </radialGradient>
        <path
          id="plate"
          d="M65 143 Q50 135 65 127L234 38Q250 30 266 38L435 127Q450 135 435 143L266 232Q250 240 234 232Z"
        />
      </defs>
      <ellipse cx="250" cy="236" rx="250" ry="224" fill="url(#halo)" />
      {[180, 90, 0].map((y, i) => (
        <g key={y} transform={`translate(0 ${y})`}>
          {Array.from({ length: 6 }, (_, j) => (
            <use
              key={j}
              href="#plate"
              y={18 - j * 3}
              stroke="url(#rim)"
              strokeOpacity={j === 0 ? 0.8 : 0.2}
              fill="#0F131C"
            />
          ))}
          <use
            href="#plate"
            stroke="url(#rim)"
            fill="url(#glass)"
            strokeWidth="1.6"
          />
          <use
            href="#plate"
            transform="translate(25 13.5) scale(.9)"
            fill="none"
            stroke="#52E5B2"
            strokeOpacity=".45"
            strokeDasharray={i === 2 ? "0" : "3 5"}
          />
          <circle cx="250" cy="245" r="3" fill="#52E5B2" />
        </g>
      ))}
      <g transform="matrix(1.55 .81 -1.55 .81 237 60)">
        <path fill="#E6EDF5" d="M0 2 50 52 100 2V82H80V47L50 80 20 47V82H0Z" />
        <path fill="#52E5B2" d="M5 0H23L50 27 77 0H95L50 46Z" />
      </g>
    </svg>
  );
}
