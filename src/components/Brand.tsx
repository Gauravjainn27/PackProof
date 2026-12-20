export function Brand() {
  return (
    <div className="brand">
      <svg aria-hidden="true" width="36" height="36" viewBox="0 0 40 40">
        <rect width="40" height="40" rx="11" fill="#163f37" />
        <g
          fill="none"
          stroke="#d7ee93"
          strokeWidth="2.5"
          strokeLinejoin="round"
        >
          <path d="M8 14l12-7 12 7-12 7zM8 14v13l12 7V21m12-7v5" />
          <path d="m24 27 3 3 7-8" />
        </g>
      </svg>
      PackProof
    </div>
  );
}

// Decorative vector pack illustration. No uploaded files or sample verdicts are displayed.
export function Carton() {
  return (
    <svg className="carton" viewBox="0 0 580 442" aria-hidden="true">
      <defs>
        <linearGradient id="paper" x1="0" y1="0" x2="1" y2=".8">
          <stop stopColor="#fffdf1" />
          <stop offset="1" stopColor="#e7e8ce" />
        </linearGradient>
        <linearGradient id="edge">
          <stop stopColor="#a2ae91" />
          <stop offset="1" stopColor="#c8cfad" />
        </linearGradient>
        <linearGradient id="tint" x1="0" y1="0" x2=".95" y2="1">
          <stop stopColor="#e6f3ac" />
          <stop offset="1" stopColor="#b6d17b" />
        </linearGradient>
        <pattern
          id="hatch"
          width="4"
          height="4"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(22)"
        >
          <path d="M0 0v4" stroke="#345f48" strokeWidth="1.3" />
        </pattern>
        <filter id="blur">
          <feGaussianBlur stdDeviation="12" />
        </filter>
      </defs>
      <ellipse
        cx="301"
        cy="371"
        rx="200"
        ry="22"
        fill="#041e17"
        opacity=".6"
        filter="url(#blur)"
      />
      <g transform="translate(109 62) rotate(-7 100 145)">
        <path d="M0 25 65 0l163 11-61 22Z" fill="#fcfff1" />
        <path d="m167 33 61-22v286l-61 31Z" fill="url(#edge)" />
        <path d="m0 25 167 8v295l-167-9Z" fill="url(#paper)" />
        <g fill="#23493d" transform="matrix(1 .05 0 1 14 56)">
          <text fontSize="10" letterSpacing="3.5">
            P I L G R I M
          </text>
          <path d="M0 19h137" stroke="#95a99a" />
          <g
            transform="translate(69 96) rotate(-35)"
            fill="none"
            stroke="#647d52"
          >
            {Array.from({ length: 15 }, (_, i) => (
              <ellipse
                key={i}
                rx={21 + i * 0.42}
                ry="55"
                transform={"rotate(" + i * 9 + ")"}
              />
            ))}
          </g>
          <text y="185" fontFamily="Georgia,serif" fontSize="21">
            Red Vine
          </text>
          <text y="207" fontFamily="Georgia,serif" fontSize="21">
            Face Serum
          </text>
          <text y="250" fontSize="10">
            30 ml
          </text>
        </g>
        <path
          d="m179 72 36-14m-36 21 36-14m-36 21 36-14m-36 21 29-11m-29 26 36-14m-36 21 36-14m-36 21 29-11"
          stroke="#789078"
          strokeWidth="2"
        />
      </g>
      <g transform="translate(292 140) rotate(7 100 120)">
        <path d="m0 0 154 7 49 22-152-6Z" fill="#f2fdd2" />
        <path d="M0 0v227l51 20V23Z" fill="#94b764" />
        <path d="M51 23 203 29v224l-152-6Z" fill="url(#tint)" />
        <g fill="#224736" transform="matrix(1 .04 0 1 64 50)">
          <text fontSize="9" letterSpacing="3.5">
            P I L G R I M
          </text>
          <text fontSize="20" fontFamily="Georgia,serif" y="47">
            Vitamin C
          </text>
          <text fontSize="20" fontFamily="Georgia,serif" y="68">
            Day Cream
          </text>
          <circle cx="73" cy="128" r="48" fill="url(#hatch)" />
          <circle cx="88" cy="127" r="36" stroke="#2a593a" fill="none" />
          <text fontSize="10" y="178">
            50 g
          </text>
        </g>
      </g>
      <path
        d="M69 104V48h56m332 0h55v56M69 345v56h56m332 0h55v-56"
        fill="none"
        stroke="#dfecae"
        strokeWidth="2.3"
      />
    </svg>
  );
}
