// Custom SVG Logo matching the brand (F with dots)
export const FlowLogo = ({ className }: { className?: string }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
    xmlns="http://www.w3.org/2000/svg"
  >
    {/* Left Dots */}
    <circle cx="5" cy="6" r="2.2" />
    <circle cx="5" cy="12" r="2.2" />
    <circle cx="5" cy="18" r="2.2" />

    {/* Top Bar */}
    <rect x="10" y="3.8" width="12" height="4.4" rx="2.2" />

    {/* Middle Bar + Vertical Stem */}
    <path d="M10 12.2C10 10.985 10.985 10 12.2 10H16.8C18.015 10 19 10.985 19 12.2C19 13.415 18.015 14.4 16.8 14.4H14.4V17.8C14.4 19.015 13.415 20 12.2 20C10.985 20 10 19.015 10 17.8V12.2Z" />
  </svg>
);

export default FlowLogo;
