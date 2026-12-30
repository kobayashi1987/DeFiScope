const paths = {
  Swap: "M3 7h17l-4-4m5 14H4l4 4",
  Liquidity: "M12 2C9 7 5 10 5 15a7 7 0 0 0 14 0c0-5-4-8-7-13ZM9 15a3 3 0 0 0 3 3",
  Analytics: "M4 20V11m8 9V4m8 16V8",
  History: "M3 4v6h6M3 10a9 9 0 1 1 1 7m8-10v5l3 2",
  wallet: "M4 6h15a2 2 0 0 1 2 2v12H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2l11-2v4m5 5h-6v5h6",
  warning: "M12 3 2 21h20L12 3Zm0 6v5m0 3v.1",
  network: "M12 2 3 7v10l9 5 9-5V7L12 2ZM3 7l9 5 9-5m-9 5v10",
  down: "M12 4v16m-7-7 7 7 7-7",
  details: "M5 3h14v18H5zM9 8h6m-6 4h6m-6 4h3",
  settings: "M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zm6 10h4v4h-4z",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3m-4 4v3",
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}
