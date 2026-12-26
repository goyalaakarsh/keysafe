export interface EnvEntry {
  key: string;
  value: string;
  masked: string;
  line_no: number;
  is_empty: boolean;
  secret_kind: string | null;
}

export interface HygieneIssue {
  line_no: number;
  key: string;
  kind: string;
  detail: string;
}

export interface EnvFileReport {
  path: string;
  file_name: string;
  repo_name: string;
  repo_root: string;
  is_example: boolean;
  is_git_repo: boolean;
  is_gitignored: boolean;
  entries: EnvEntry[];
  secret_count: number;
  empty_count: number;
  hygiene_issues: HygieneIssue[];
  missing_from_example: string[];
  extra_not_in_example: string[];
}

export interface CrossRepoKey {
  key: string;
  occurrences: number;
  repos: string[];
  files: string[];
  has_value_drift: boolean;
  distinct_values: number;
}

export interface SecretAlert {
  repo_name: string;
  file_name: string;
  path: string;
  key: string;
  line_no: number;
  secret_kind: string;
  masked: string;
  unignored_leak_risk: boolean;
}

export interface ScanReport {
  root: string;
  files: EnvFileReport[];
  cross_repo_keys: CrossRepoKey[];
  alerts: SecretAlert[];
  total_files: number;
  total_repos: number;
  total_drift_issues: number;
  total_alerts: number;
  unignored_files: number;
}
