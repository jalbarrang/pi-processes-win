export const CHANNELS = {
  STARTED: "processes:started",
  ENDED: "processes:ended",
  OUTPUT_CHANGED: "processes:output_changed",
  CHANGED: "processes:changed",

  REQUEST_LIST: "processes:request:list",
  REQUEST_GET: "processes:request:get",
  REQUEST_OUTPUT: "processes:request:output",
  REQUEST_COMBINED_OUTPUT: "processes:request:combined_output",
  REQUEST_LOG_FILES: "processes:request:log_files",
  REQUEST_FILE_SIZE: "processes:request:file_size",
  REQUEST_CONFIG: "processes:request:config",

  COMMAND_START: "processes:command:start",
  COMMAND_KILL: "processes:command:kill",
  COMMAND_CLEAR: "processes:command:clear",

  COMMAND_ADOPT: "processes:command:adopt",

  COMMAND_PIN: "processes:command:pin",

  LOGS_SUBSCRIBE: "processes:logs:subscribe",
  LOGS_UNSUBSCRIBE: "processes:logs:unsubscribe",
  LOGS_CHUNK: "processes:logs:chunk",

  NOTIFICATION: "processes:notification",
} as const;
