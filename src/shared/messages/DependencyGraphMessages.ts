// Messages of the dependency graph page (dependency_graph.ts → DependencyGraphView.ts)
import { MessageOf, is_source_name, is_string_array, one_of } from './MessageGuard';


export const DEPENDENCY_GRAPH_REQUESTS = {
  open_file: { source: is_source_name },
  recenter: { source: is_source_name },
  set_depth: { depth: one_of('1', '2', 'all') },
  /** Types that are hidden; only types of the graph count */
  set_hidden_types: { types: is_string_array },
  show_all: {},
  copy_mermaid: {},
  open_dependency_editor: {},
};

export type DependencyGraphRequest = MessageOf<typeof DEPENDENCY_GRAPH_REQUESTS>;
