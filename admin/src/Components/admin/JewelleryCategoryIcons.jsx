const iconProps = {
  viewBox: "0 0 100 100",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 3,
  strokeLinecap: "round",
  strokeLinejoin: "round",
};

/* =========================================================
   RING
========================================================= */

export function RingIcon({ className = "" }) {
  return (
    <svg {...iconProps} className={className}>
      <path d="M38 37 L50 20 L62 37" />
      <path d="M38 37 L50 32 L62 37" />

      <circle
        cx="50"
        cy="61"
        r="23"
      />

      <path d="M37 45 C39 39 44 35 50 35 C56 35 61 39 63 45" />
    </svg>
  );
}

/* =========================================================
   NECKLACE
========================================================= */

export function NecklaceIcon({
  className = "",
}) {
  return (
    <svg {...iconProps} className={className}>

      <path d="M25 23 C28 48 37 57 50 60 C63 57 72 48 75 23" />

      <path d="M25 23 C29 48 38 58 50 61 C62 58 71 48 75 23" />

      <circle
        cx="25"
        cy="23"
        r="3"
      />

      <circle
        cx="75"
        cy="23"
        r="3"
      />

      <path d="M50 60 L43 70 L50 82 L57 70 Z" />

      <circle
        cx="50"
        cy="72"
        r="3"
      />

    </svg>
  );
}

/* =========================================================
   EARRINGS
========================================================= */

export function EarringIcon({
  className = "",
}) {
  return (
    <svg {...iconProps} className={className}>

      {/* Hooks */}

      <path d="M34 22 C30 22 28 25 28 29 C28 34 32 36 36 36" />

      <path d="M66 22 C70 22 72 25 72 29 C72 34 68 36 64 36" />

      {/* Earrings */}

      <path d="M36 36 C32 43 27 48 27 59 C27 70 36 79 43 79 C50 79 53 72 50 64" />

      <path d="M64 36 C68 43 73 48 73 59 C73 70 64 79 57 79 C50 79 47 72 50 64" />

      <path d="M36 45 L43 58 L36 69" />

      <path d="M64 45 L57 58 L64 69" />

      <circle
        cx="36"
        cy="69"
        r="3"
      />

      <circle
        cx="64"
        cy="69"
        r="3"
      />

    </svg>
  );
}

/* =========================================================
   BRACELET
========================================================= */

export function BraceletIcon({
  className = "",
}) {
  return (
    <svg {...iconProps} className={className}>

      <ellipse
        cx="50"
        cy="50"
        rx="31"
        ry="25"
      />

      <path d="M26 34 L31 30" />
      <path d="M34 28 L39 26" />
      <path d="M43 25 L48 24" />
      <path d="M53 24 L58 25" />
      <path d="M63 27 L68 30" />
      <path d="M72 33 L76 38" />

      <path d="M29 69 L34 73" />
      <path d="M39 75 L44 76" />
      <path d="M50 76 L55 76" />
      <path d="M61 74 L66 72" />

      <rect
        x="45"
        y="72"
        width="10"
        height="6"
        rx="2"
      />

    </svg>
  );
}
/* =========================================================
   BANGLES
========================================================= */

export function BanglesIcon({
  className = "",
}) {
  return (
    <svg {...iconProps} className={className}>

      {/* Stacked bangles */}
      <ellipse
        cx="50"
        cy="52"
        rx="30"
        ry="22"
      />

      <ellipse
        cx="50"
        cy="47"
        rx="30"
        ry="22"
      />

      <ellipse
        cx="50"
        cy="42"
        rx="30"
        ry="22"
      />

      {/* Small decorative beads */}
      <circle
        cx="25"
        cy="38"
        r="3"
      />

      <circle
        cx="75"
        cy="38"
        r="3"
      />

      <circle
        cx="30"
        cy="62"
        r="3"
      />

      <circle
        cx="70"
        cy="62"
        r="3"
      />

    </svg>
  );
}

/* =========================================================
   PENDANT
========================================================= */

export function PendantIcon({
  className = "",
}) {
  return (
    <svg {...iconProps} className={className}>

      <path d="M44 22 H56 L54 36 H46 Z" />

      <path d="M46 36 L32 55 C27 62 30 72 38 77 C45 82 55 82 62 77 C70 72 73 62 68 55 L54 36" />

      <path d="M50 44 L40 61 L50 72 L60 61 Z" />

      <circle
        cx="50"
        cy="61"
        r="3"
      />

    </svg>
  );
}

/* =========================================================
   ANKLET
========================================================= */

export function AnkletIcon({
  className = "",
}) {
  return (
    <svg {...iconProps} className={className}>

      {/* Lower leg */}
      <path d="M38 18 C39 30 39 41 40 51" />
      <path d="M62 18 C61 30 61 41 60 51" />

      {/* Ankle */}
      <path d="M40 51 C39 55 41 59 46 60" />
      <path d="M60 51 C61 55 59 59 54 60" />

      {/* Foot */}
      <path d="M46 60 C43 63 40 67 35 71 C30 75 25 78 20 80" />
      <path d="M54 60 C58 64 63 68 68 71 C73 74 78 76 84 77" />

      {/* Anklet band */}
      <path d="M39 50 C44 54 56 54 61 50" />
      <path d="M40 55 C45 59 55 59 60 55" />

      {/* Anklet beads */}
      <circle cx="43" cy="54" r="2.5" />
      <circle cx="50" cy="57" r="3" />
      <circle cx="57" cy="54" r="2.5" />

      {/* Hanging charms */}
      <path d="M43 56 L43 66" />
      <circle cx="43" cy="69" r="3" />

      <path d="M50 59 L50 70" />
      <circle cx="50" cy="74" r="3" />

      <path d="M57 56 L57 66" />
      <circle cx="57" cy="69" r="3" />

    </svg>
  );
}


/* =========================================================
   CHAIN
========================================================= */

export function ChainIcon({
  className = "",
}) {
  return (
    <svg {...iconProps} className={className}>

      <path d="M27 25 C20 25 17 32 21 38 L28 47 C32 52 39 52 44 48" />

      <path d="M73 25 C80 25 83 32 79 38 L72 47 C68 52 61 52 56 48" />

      <path d="M35 32 L43 41" />

      <path d="M65 32 L57 41" />

      <path d="M28 47 L36 56" />

      <path d="M72 47 L64 56" />

      <path d="M36 56 C40 64 46 69 50 69 C54 69 60 64 64 56" />

      <ellipse
        cx="50"
        cy="76"
        rx="9"
        ry="6"
      />

      <path d="M45 76 H55" />

    </svg>
  );
}

/* =========================================================
   RENTALS / BRIDAL JEWELLERY
========================================================= */

export function RentalsIcon({
  className = "",
}) {
  return (
    <svg {...iconProps} className={className}>

      <path d="M18 61 L25 50 L34 53 L41 43 L50 49 L59 43 L66 53 L75 50 L82 61" />

      <path d="M23 61 C25 72 34 79 50 79 C66 79 75 72 77 61" />

      <path d="M30 50 L34 35 L43 42 L50 28 L57 42 L66 35 L70 50" />

      <circle
        cx="34"
        cy="35"
        r="3"
      />

      <circle
        cx="50"
        cy="28"
        r="3"
      />

      <circle
        cx="66"
        cy="35"
        r="3"
      />

      <path d="M42 58 L50 68 L58 58" />

    </svg>
  );
}
