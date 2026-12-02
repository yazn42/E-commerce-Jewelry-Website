import "./AdminSkeleton.css";

export function SkeletonBlock({ className = "", style }) {
  return <span aria-hidden="true" className={`admin-skeleton ${className}`} style={style} />;
}

export function SkeletonTableRows({ columns, rows = 5, widths = [] }) {
  return Array.from({ length: rows }, (_, rowIndex) => (
    <tr className="admin-skeleton-table-row" key={rowIndex} aria-hidden="true">
      {Array.from({ length: columns }, (_, columnIndex) => (
        <td key={columnIndex}>
          <SkeletonBlock
            style={{
              width: widths[columnIndex] || ["76%", "58%", "68%", "46%"][columnIndex % 4],
            }}
          />
        </td>
      ))}
    </tr>
  ));
}
