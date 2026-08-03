import { ApiJMcpService, ApiJMcpServiceOptions } from "./ApiJMcpService";
import { runStdioServer } from "./JsonRpcServer";

runStdioServer(new ApiJMcpService(parseOptions(process.argv.slice(2))));

function parseOptions(args: string[]): ApiJMcpServiceOptions {
  const options: ApiJMcpServiceOptions = {};
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index + 1];
    if (args[index] === "--authorized-roots" && value) {
      options.authorizationFile = value;
      index += 1;
    } else if (args[index] === "--data-directory" && value) {
      options.dataDirectory = value;
      index += 1;
    } else {
      throw new Error(`MCP_INVALID_STARTUP_ARGUMENT: ${args[index]}`);
    }
  }
  return options;
}
