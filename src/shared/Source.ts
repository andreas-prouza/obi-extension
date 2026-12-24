

export interface IQualifiedSource {
  "source-lib": string
  "source-file": string
  "source-member": string
  "use-regex"?: boolean
  "show-empty-folders"?: boolean
  path?: string
  description?: string
}

export interface ISourceInfo {
  description?: string
}

export interface ISourceInfos {
  [key: string]: ISourceInfo
}



export interface ISource {
  [source: string]: string
}

export interface ISourceList {
  "new-objects": string[],
  "changed-sources": string[],
  "dependencies"?: string[],
  "old-sources"?: string[]
}
