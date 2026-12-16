// Messages of the build statistics page (build_statistics.ts → BuildStatisticsView.ts)
import { MessageOf, is_non_empty_string, is_source_name, is_string, one_of } from './MessageGuard';


export const BUILD_STATISTICS_REQUESTS = {
  /** package / branch: '' for all; other values must be choices of the page */
  set_filter: { period: one_of('7', '30', '90', 'all'), package: is_string, branch: is_string },
  /** History folder name; only folders of the build index are opened */
  open_build: { dir: is_non_empty_string },
  open_source: { source: is_source_name },
};

export type BuildStatisticsRequest = MessageOf<typeof BUILD_STATISTICS_REQUESTS>;
