import { runAction } from './github.js';
import * as core from '@actions/core';
import { formatError } from './errors.js';

void runAction().catch((error: unknown) => {
  core.setFailed(formatError(error));
  core.debug(formatError(error, true));
});
