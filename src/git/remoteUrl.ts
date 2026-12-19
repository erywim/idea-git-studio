export interface ParsedRemoteWeb {
  provider: 'github' | 'gitlab' | 'bitbucket' | 'gitee' | 'azure' | 'generic';
  webBaseUrl: string;
}

/**
 * Parses a Git remote URL (SSH or HTTPS) into a normalized web base URL.
 */
export function parseRemoteWebUrl(remoteUrl: string): ParsedRemoteWeb | null {
  const trimmed = remoteUrl.trim();
  if (!trimmed) {
    return null;
  }

  let host = '';
  let repoPath = '';

  // SCP-like SSH syntax: git@github.com:owner/repo.git
  const scpMatch = trimmed.match(/^(?:[^@]+@)?([^:/]+):(.+)$/);
  if (scpMatch && !trimmed.includes('://')) {
    host = scpMatch[1];
    repoPath = scpMatch[2];
  } else {
    try {
      const normalized = trimmed.startsWith('ssh://') ? trimmed.replace(/^ssh:\/\//, 'https://') : trimmed;
      const parsed = new URL(normalized);
      host = parsed.host;
      repoPath = parsed.pathname.replace(/^\/+/, '');
    } catch {
      return null;
    }
  }

  repoPath = repoPath.replace(/\.git$/i, '').replace(/\/+$/, '');
  if (!host || !repoPath) {
    return null;
  }

  const lowerHost = host.toLowerCase();
  const webBaseUrl = `https://${host}/${repoPath}`;

  if (lowerHost.includes('github')) {
    return { provider: 'github', webBaseUrl };
  }
  if (lowerHost.includes('gitlab')) {
    return { provider: 'gitlab', webBaseUrl };
  }
  if (lowerHost.includes('bitbucket')) {
    return { provider: 'bitbucket', webBaseUrl };
  }
  if (lowerHost.includes('gitee')) {
    return { provider: 'gitee', webBaseUrl };
  }
  if (lowerHost.includes('dev.azure.com') || lowerHost.includes('visualstudio.com')) {
    return { provider: 'azure', webBaseUrl };
  }
  return { provider: 'generic', webBaseUrl };
}

export function buildRemoteLink(
  remoteUrl: string,
  kind: 'commit' | 'branch' | 'file',
  value: string,
  branchForFile = 'HEAD'
): string | null {
  const parsed = parseRemoteWebUrl(remoteUrl);
  if (!parsed) {
    return null;
  }
  const { provider, webBaseUrl } = parsed;
  const encodedVal = value
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');

  if (kind === 'commit') {
    if (provider === 'gitlab') {
      return `${webBaseUrl}/-/commit/${encodeURIComponent(value)}`;
    }
    if (provider === 'bitbucket') {
      return `${webBaseUrl}/commits/${encodeURIComponent(value)}`;
    }
    return `${webBaseUrl}/commit/${encodeURIComponent(value)}`;
  }

  if (kind === 'branch') {
    if (provider === 'gitlab') {
      return `${webBaseUrl}/-/tree/${encodedVal}`;
    }
    if (provider === 'bitbucket') {
      return `${webBaseUrl}/src/${encodedVal}`;
    }
    return `${webBaseUrl}/tree/${encodedVal}`;
  }

  const encodedBranch = branchForFile
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  if (provider === 'gitlab') {
    return `${webBaseUrl}/-/blob/${encodedBranch}/${encodedVal}`;
  }
  if (provider === 'bitbucket') {
    return `${webBaseUrl}/src/${encodedBranch}/${encodedVal}`;
  }
  return `${webBaseUrl}/blob/${encodedBranch}/${encodedVal}`;
}
