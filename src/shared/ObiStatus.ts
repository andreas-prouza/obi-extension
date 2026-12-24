// status.json of the OBI backend (Constants.OBI_STATUS_FILE): the result of its last action


export interface ObiStatus {
  /** Version of the backend */
  version?: number;
  /** 'error' after an error; the backend ends with exit code 0 also then */
  status?: string;
  message?: string;
  details?: string;
  /** Action refresh_cmds: commands and variables per source */
  sources?: unknown;
}
