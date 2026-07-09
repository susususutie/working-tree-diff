import * as cp from 'child_process';
import * as path from 'path';
import * as vscode from 'vscode';

type ChangeStatus = 'M' | 'A' | 'D' | '??';
type ViewMode = 'list' | 'tree';

interface ChangedFile {
  status: ChangeStatus;
  filePath: string;
}

interface DiffDocumentQuery {
  kind: 'target' | 'empty';
  workspaceRoot: string;
  target: string;
  filePath: string;
}

const diffScheme = 'working-tree-diff';

export function activate(context: vscode.ExtensionContext): void {
  const provider = new ChangedFilesProvider();
  const contentProvider = new DiffContentProvider();
  const treeView = vscode.window.createTreeView('workingTreeDiff.files', {
    treeDataProvider: provider,
    showCollapseAll: false,
    canSelectMany: false
  });

  context.subscriptions.push(
    treeView,
    treeView.onDidChangeCheckboxState((event) => {
      provider.updateCheckedFiles(event.items);
    }),
    vscode.workspace.registerTextDocumentContentProvider(diffScheme, contentProvider),
    vscode.commands.registerCommand('workingTreeDiff.compareWithRef', async () => {
      await compareWithRef(provider);
    }),
    vscode.commands.registerCommand('workingTreeDiff.compareWithBranch', async () => {
      await compareWithRef(provider);
    }),
    vscode.commands.registerCommand('workingTreeDiff.refresh', async () => {
      await provider.refreshFromGit();
    }),
    vscode.commands.registerCommand('workingTreeDiff.clearComparison', () => {
      provider.clearComparison();
    }),
    vscode.commands.registerCommand('workingTreeDiff.showTreeView', () => {
      provider.setViewMode('tree');
    }),
    vscode.commands.registerCommand('workingTreeDiff.showListView', () => {
      provider.setViewMode('list');
    }),
    vscode.commands.registerCommand('workingTreeDiff.openFileDiff', async (item?: ChangedFileItem) => {
      if (item instanceof ChangedFileItem) {
        await openFileDiff(provider.workspaceRoot, provider.target, item.changedFile);
      }
    })
  );
}

export function deactivate(): void {
  // No resources need manual cleanup.
}

async function compareWithRef(provider: ChangedFilesProvider): Promise<void> {
  const workspaceRoot = getWorkspaceRoot();
  if (!workspaceRoot) {
    vscode.window.showErrorMessage('Open a workspace folder before comparing Git changes.');
    return;
  }

  const target = await pickTarget(workspaceRoot);
  if (!target) {
    return;
  }

  await provider.load(workspaceRoot, target);
  await vscode.commands.executeCommand('workingTreeDiff.files.focus');
}

function getWorkspaceRoot(): string | undefined {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return undefined;
  }

  if (folders.length === 1) {
    return folders[0].uri.fsPath;
  }

  const activeFile = vscode.window.activeTextEditor?.document.uri;
  if (activeFile) {
    const folder = vscode.workspace.getWorkspaceFolder(activeFile);
    if (folder) {
      return folder.uri.fsPath;
    }
  }

  return folders[0].uri.fsPath;
}

async function pickTarget(workspaceRoot: string): Promise<string | undefined> {
  const branches = await getBranches(workspaceRoot);
  const quickPick = vscode.window.createQuickPick();

  quickPick.title = 'Compare working tree with ref or commit';
  quickPick.placeholder = 'Select a branch, or type any ref / commit id';
  quickPick.items = branches.map((branch) => ({ label: branch }));
  quickPick.matchOnDescription = true;
  quickPick.matchOnDetail = true;

  return new Promise((resolve) => {
    let settled = false;

    quickPick.onDidAccept(() => {
      settled = true;
      const target = quickPick.selectedItems[0]?.label || quickPick.value;
      quickPick.hide();
      resolve(target.trim() || undefined);
    });
    quickPick.onDidHide(() => {
      quickPick.dispose();
      if (!settled) {
        resolve(undefined);
      }
    });
    quickPick.show();
  });
}

async function getBranches(workspaceRoot: string): Promise<string[]> {
  try {
    const output = await git(['branch', '--all', '--format=%(refname:short)'], workspaceRoot);
    return Array.from(new Set(output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))).sort();
  } catch {
    return [];
  }
}

async function getChangedFiles(workspaceRoot: string, target: string): Promise<ChangedFile[]> {
  await git(['rev-parse', '--verify', `${target}^{commit}`], workspaceRoot);

  const diffOutput = await git(['diff', '--no-renames', '--name-status', target], workspaceRoot);
  const changes = parseNameStatus(diffOutput);
  const trackedPaths = new Set(changes.map((change) => change.filePath));

  const untrackedOutput = await git(['ls-files', '--others', '--exclude-standard'], workspaceRoot);
  for (const filePath of untrackedOutput.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)) {
    if (!trackedPaths.has(filePath)) {
      changes.push({ status: '??', filePath });
    }
  }

  return changes.sort((a, b) => a.filePath.localeCompare(b.filePath));
}

function parseNameStatus(output: string): ChangedFile[] {
  const changes: ChangedFile[] = [];

  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }

    const [rawStatus, ...pathParts] = line.split('\t');
    const status = normalizeStatus(rawStatus);
    const filePath = pathParts[pathParts.length - 1];

    if (status && filePath) {
      changes.push({ status, filePath });
    }
  }

  return changes;
}

function normalizeStatus(status: string): ChangeStatus | undefined {
  const first = status[0];
  if (first === 'M' || first === 'A' || first === 'D') {
    return first;
  }

  return undefined;
}

async function openFileDiff(
  workspaceRoot: string | undefined,
  target: string | undefined,
  changedFile: ChangedFile
): Promise<void> {
  if (!workspaceRoot || !target) {
    vscode.window.showErrorMessage('Run "Working Tree Diff: Compare with Ref" before opening a diff.');
    return;
  }

  const left = changedFile.status === 'A' || changedFile.status === '??'
    ? createDiffUri({ kind: 'empty', workspaceRoot, target, filePath: changedFile.filePath })
    : createDiffUri({ kind: 'target', workspaceRoot, target, filePath: changedFile.filePath });

  const right = changedFile.status === 'D'
    ? createDiffUri({ kind: 'empty', workspaceRoot, target, filePath: changedFile.filePath })
    : vscode.Uri.file(path.join(workspaceRoot, changedFile.filePath));

  const title = `${changedFile.filePath} (${target} <-> working tree)`;
  await vscode.commands.executeCommand('vscode.diff', left, right, title);
}

function createDiffUri(query: DiffDocumentQuery): vscode.Uri {
  const suffix = query.kind === 'empty' ? 'empty' : 'target';
  return vscode.Uri.from({
    scheme: diffScheme,
    path: `/${query.filePath}.${suffix}`,
    query: encodeURIComponent(JSON.stringify(query))
  });
}

type TreeNode = DirectoryItem | ChangedFileItem | MessageItem;

class ChangedFilesProvider implements vscode.TreeDataProvider<TreeNode> {
  private readonly onDidChangeTreeDataEmitter = new vscode.EventEmitter<TreeNode | undefined | null | void>();
  readonly onDidChangeTreeData = this.onDidChangeTreeDataEmitter.event;

  workspaceRoot: string | undefined;
  target: string | undefined;
  private files: ChangedFile[] = [];
  private viewMode: ViewMode = 'list';
  private readonly checkedFiles = new Set<string>();

  constructor() {
    void this.updateViewModeContext();
  }

  async load(workspaceRoot: string, target: string): Promise<void> {
    this.workspaceRoot = workspaceRoot;
    this.target = target;
    this.checkedFiles.clear();
    await this.refreshFromGit();
  }

  async refreshFromGit(): Promise<void> {
    if (!this.workspaceRoot || !this.target) {
      this.files = [];
      this.onDidChangeTreeDataEmitter.fire();
      return;
    }

    try {
      this.files = await getChangedFiles(this.workspaceRoot, this.target);
      this.removeCheckedFilesThatNoLongerExist();
      if (this.files.length === 0) {
        vscode.window.showInformationMessage(`No working tree changes compared with ${this.target}.`);
      }
    } catch (error) {
      this.files = [];
      vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
    } finally {
      this.onDidChangeTreeDataEmitter.fire();
    }
  }

  clearComparison(): void {
    if (!this.workspaceRoot && !this.target && this.files.length === 0) {
      vscode.window.showInformationMessage('No Working Tree Diff comparison to clear.');
      return;
    }

    this.workspaceRoot = undefined;
    this.target = undefined;
    this.files = [];
    this.checkedFiles.clear();
    this.onDidChangeTreeDataEmitter.fire();
  }

  getTreeItem(element: TreeNode): vscode.TreeItem {
    return element;
  }

  getChildren(element?: TreeNode): TreeNode[] {
    if (element instanceof DirectoryItem) {
      return this.getDirectoryChildren(element.directoryPath);
    }

    if (!this.workspaceRoot || !this.target) {
      return [
        new MessageItem('Compare Working Tree with', 'workingTreeDiff.compareWithRef')
      ];
    }

    if (this.files.length === 0) {
      return [
        new MessageItem(`No changes compared with ${this.target}.`)
      ];
    }

    return this.getChangedFileItems();
  }

  setViewMode(viewMode: ViewMode): void {
    if (this.viewMode === viewMode) {
      return;
    }

    this.viewMode = viewMode;
    void this.updateViewModeContext();
    this.onDidChangeTreeDataEmitter.fire();
  }

  updateCheckedFiles(items: ReadonlyArray<[TreeNode, vscode.TreeItemCheckboxState]>): void {
    for (const [item, state] of items) {
      if (!(item instanceof ChangedFileItem)) {
        continue;
      }

      if (state === vscode.TreeItemCheckboxState.Checked) {
        this.checkedFiles.add(item.changedFile.filePath);
      } else {
        this.checkedFiles.delete(item.changedFile.filePath);
      }
    }

    this.onDidChangeTreeDataEmitter.fire();
  }

  private getChangedFileItems(): TreeNode[] {
    if (this.viewMode === 'list') {
      return this.files.map((file) => new ChangedFileItem(file, this.isChecked(file), file.filePath));
    }

    const rootDirectories = new Set<string>();
    const rootFiles: TreeNode[] = [];

    for (const file of this.files) {
      const [firstPart, ...rest] = file.filePath.split('/');
      if (rest.length === 0) {
        rootFiles.push(new ChangedFileItem(file, this.isChecked(file), file.filePath));
      } else {
        rootDirectories.add(firstPart);
      }
    }

    return [
      ...Array.from(rootDirectories).sort().map((directoryPath) => new DirectoryItem(directoryPath)),
      ...sortTreeNodes(rootFiles)
    ];
  }

  private getDirectoryChildren(directoryPath: string): TreeNode[] {
    const childDirectories = new Set<string>();
    const childFiles: TreeNode[] = [];
    const prefix = `${directoryPath}/`;

    for (const file of this.files) {
      if (!file.filePath.startsWith(prefix)) {
        continue;
      }

      const restPath = file.filePath.slice(prefix.length);
      const [firstPart, ...rest] = restPath.split('/');
      if (rest.length === 0) {
        childFiles.push(new ChangedFileItem(file, this.isChecked(file), firstPart));
      } else {
        childDirectories.add(`${directoryPath}/${firstPart}`);
      }
    }

    return [
      ...Array.from(childDirectories).sort().map((childPath) => new DirectoryItem(childPath)),
      ...sortTreeNodes(childFiles)
    ];
  }

  private isChecked(file: ChangedFile): boolean {
    return this.checkedFiles.has(file.filePath);
  }

  private removeCheckedFilesThatNoLongerExist(): void {
    const currentFiles = new Set(this.files.map((file) => file.filePath));

    for (const filePath of this.checkedFiles) {
      if (!currentFiles.has(filePath)) {
        this.checkedFiles.delete(filePath);
      }
    }
  }

  private async updateViewModeContext(): Promise<void> {
    await vscode.commands.executeCommand('setContext', 'workingTreeDiff.viewMode', this.viewMode);
  }
}

class DirectoryItem extends vscode.TreeItem {
  readonly directoryPath: string;

  constructor(directoryPath: string) {
    super(path.posix.basename(directoryPath), vscode.TreeItemCollapsibleState.Expanded);

    this.directoryPath = directoryPath;
    this.tooltip = directoryPath;
    this.contextValue = 'workingTreeDiffDirectory';
    this.iconPath = new vscode.ThemeIcon('folder');
  }
}

function sortTreeNodes<T extends vscode.TreeItem>(items: T[]): T[] {
  return items.sort((a, b) => String(a.label).localeCompare(String(b.label)));
}

class ChangedFileItem extends vscode.TreeItem {
  constructor(readonly changedFile: ChangedFile, checked: boolean, label: string) {
    super(label, vscode.TreeItemCollapsibleState.None);

    this.tooltip = `${statusLabel(changedFile.status)} - ${changedFile.filePath}`;
    this.contextValue = 'changedFile';
    this.iconPath = new vscode.ThemeIcon(statusIcon(changedFile.status), statusIconColor(changedFile.status));
    this.checkboxState = checked ? vscode.TreeItemCheckboxState.Checked : vscode.TreeItemCheckboxState.Unchecked;
    this.command = {
      command: 'workingTreeDiff.openFileDiff',
      title: 'Open File Diff',
      arguments: [this]
    };
  }
}

class MessageItem extends vscode.TreeItem {
  constructor(message: string, command?: string) {
    super(message, vscode.TreeItemCollapsibleState.None);
    this.iconPath = new vscode.ThemeIcon('info');
    this.contextValue = 'workingTreeDiffMessage';

    if (command) {
      this.command = {
        command,
        title: message
      };
    }
  }
}

class DiffContentProvider implements vscode.TextDocumentContentProvider {
  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const query = JSON.parse(decodeURIComponent(uri.query)) as DiffDocumentQuery;
    if (query.kind === 'empty') {
      return '';
    }

    try {
      return await git(['show', `${query.target}:${query.filePath}`], query.workspaceRoot);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return `Unable to load ${query.filePath} from ${query.target}.\n\n${message}`;
    }
  }
}

function statusLabel(status: ChangeStatus): string {
  switch (status) {
    case 'M':
      return 'Modified';
    case 'A':
      return 'Added';
    case 'D':
      return 'Deleted';
    case '??':
      return 'Untracked';
  }
}

function statusIcon(status: ChangeStatus): string {
  switch (status) {
    case 'M':
      return 'diff-modified';
    case 'A':
    case '??':
      return 'diff-added';
    case 'D':
      return 'diff-removed';
  }
}

function statusIconColor(status: ChangeStatus): vscode.ThemeColor {
  switch (status) {
    case 'M':
      return new vscode.ThemeColor('gitDecoration.modifiedResourceForeground');
    case 'A':
    case '??':
      return new vscode.ThemeColor('gitDecoration.addedResourceForeground');
    case 'D':
      return new vscode.ThemeColor('gitDecoration.deletedResourceForeground');
  }
}

function git(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    cp.execFile('git', args, { cwd, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error((stderr || stdout || error.message).trim()));
        return;
      }

      resolve(stdout);
    });
  });
}
