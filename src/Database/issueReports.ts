const reportContainsTextOrNumber = /[\p{L}\p{N}]/u;

export const normalizeIssueReport = (value?: string | null): string => {
  const report = value?.trim() ?? "";
  return reportContainsTextOrNumber.test(report) ? report : "";
};
