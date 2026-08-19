import * as core from '@actions/core';
import * as github from '@actions/github';
import { resolveConfig } from './config.js';
import { runScan } from './scanner.js';
import { toMarkdownReport, writeJsonReport } from './report.js';
import { formatError } from './errors.js';
import { ZodError } from 'zod';

const COMMENT_MARKER = '<!-- urldn-link-check-report -->';

export function getBooleanInput(name: string, fallback: boolean): boolean {
  const raw = core.getInput(name);
  if (!raw) return fallback;
  switch (raw.trim().toLowerCase()) {
    case 'true':
    case 'yes':
    case 'on':
    case '1':
      return true;
    case 'false':
    case 'no':
    case 'off':
    case '0':
      return false;
    default:
      throw new Error(`Invalid value for "${name}": "${raw}" (expected true or false).`);
  }
}

export function getNumberInput(name: string, fallback: number): number {
  const raw = core.getInput(name);
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid value for "${name}": "${raw}" (expected a positive number).`);
  }
  return parsed;
}

/** Main entrypoint used by `action.yml` (`node dist/github.js`). */
export async function runAction(): Promise<void> {
  try {
    const path = core.getInput('path') || 'docs';
    const failOnBroken = getBooleanInput('fail-on-broken', true);
    const failOnRedirect = getBooleanInput('fail-on-redirect', false);
    const failOnHttp = getBooleanInput('fail-on-http', false);
    const maxUrlLength = getNumberInput('max-url-length', 80);
    const output = core.getInput('output') || undefined;
    const commentOnPr = getBooleanInput('comment-on-pr', true);
    const token = core.getInput('github-token') || process.env.GITHUB_TOKEN;

    const config = resolveConfig({
      path,
      failOnBroken,
      failOnRedirect,
      failOnHttp,
      maxUrlLength,
      output,
    });

    core.info(`Scanning "${config.path}" for links...`);
    const report = await runScan(config);
    const markdown = toMarkdownReport(report);

    try {
      await core.summary.addRaw(markdown).write();
    } catch (error) {
      core.warning(`Failed to write step summary: ${formatError(error)}`);
    }

    if (output) {
      await writeJsonReport(report, output);
      core.setOutput('report-path', output);
    }

    core.setOutput('broken-links', String(report.summary.broken));
    core.setOutput('redirect-links', String(report.summary.redirects));
    core.setOutput('insecure-links', String(report.summary.insecureHttp));
    core.setOutput('total-links', String(report.summary.uniqueLinks));

    const context = github.context;
    const pullRequest = context.payload.pull_request;

    if (commentOnPr && token && pullRequest) {
      try {
        await upsertPullRequestComment(token, markdown);
      } catch (error) {
        core.warning(`Failed to update PR comment: ${formatError(error)}`);
      }
    } else if (commentOnPr && pullRequest && !token) {
      core.warning('Skipping PR comment: no github-token was provided.');
    }

    const shouldFail =
      (failOnBroken && report.summary.broken > 0) ||
      (failOnRedirect && report.summary.redirects > 0) ||
      (failOnHttp && report.summary.insecureHttp > 0) ||
      report.fileErrors.length > 0;

    if (shouldFail) {
      core.setFailed(
        `Link check failed: ${report.summary.broken} broken, ${report.summary.redirects} redirects, ` +
          `${report.summary.insecureHttp} insecure http link(s), ${report.fileErrors.length} file error(s).`,
      );
    } else {
      core.info('Link check passed.');
    }
  } catch (error) {
    if (error instanceof ZodError) {
      core.setFailed(
        [
          'Invalid configuration:',
          ...error.issues.map((issue) => `- ${issue.path.join('.') || 'options'}: ${issue.message}`),
        ].join('\n'),
      );
    } else {
      core.setFailed(formatError(error));
    }
    core.debug(formatError(error, true));
  }
}

async function upsertPullRequestComment(token: string, body: string): Promise<void> {
  const octokit = github.getOctokit(token);
  const context = github.context;
  const pullRequest = context.payload.pull_request;
  if (!pullRequest) return;

  const commentBody = `${COMMENT_MARKER}\n${body}`;

  const { data: comments } = await octokit.rest.issues.listComments({
    owner: context.repo.owner,
    repo: context.repo.repo,
    issue_number: pullRequest.number,
  });

  const existing = comments.find((comment) => comment.body?.includes(COMMENT_MARKER));

  if (existing) {
    await octokit.rest.issues.updateComment({
      owner: context.repo.owner,
      repo: context.repo.repo,
      comment_id: existing.id,
      body: commentBody,
    });
  } else {
    await octokit.rest.issues.createComment({
      owner: context.repo.owner,
      repo: context.repo.repo,
      issue_number: pullRequest.number,
      body: commentBody,
    });
  }
}
