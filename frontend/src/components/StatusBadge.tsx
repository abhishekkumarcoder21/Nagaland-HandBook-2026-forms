const STATUS_MAP: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: "Draft", cls: "bg-gray-100 text-gray-800 border-gray-300" },
  SUBMITTED: { label: "Submitted", cls: "bg-blue-50 text-blue-800 border-blue-200" },
  UNDER_REVIEW: { label: "Under Review", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  RESUBMITTED: { label: "Resubmitted", cls: "bg-indigo-50 text-indigo-800 border-indigo-200" },
  CORRECTION_REQUESTED: { label: "Correction Required", cls: "bg-orange-50 text-orange-800 border-orange-300" },
  APPROVED: { label: "Approved", cls: "bg-green-100 text-green-900 border-green-300" },
  REJECTED: { label: "Rejected", cls: "bg-red-50 text-red-800 border-red-300" },
  ACTIVE: { label: "Active", cls: "bg-green-100 text-green-900 border-green-300" },
  INACTIVE: { label: "Inactive", cls: "bg-red-50 text-red-800 border-red-200" },
  NOT_SUBMITTED: { label: "Not Submitted", cls: "bg-gray-100 text-gray-600 border-gray-200" },
};

export function StatusBadge({ status }: { status: string }) {
  const info = STATUS_MAP[status] || {
    label: status,
    cls: "bg-gray-100 text-gray-700 border-gray-300",
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${info.cls}`}
    >
      {info.label}
    </span>
  );
}
