import * as vscode from 'vscode';
import * as path from 'path';
import { SpringControllerParser } from './parser/SpringControllerParser.js';
import { ApiDocumentProvider } from './providers/ApiDocumentProvider.js';
import { ApiTreeProvider } from './providers/ApiTreeProvider.js';
import { AuthorizedRoots } from './mcp/AuthorizedRoots.js';
import { KiroHostAdapter } from './host/KiroHostAdapter.js';
import { RuntimeResourceManager } from './host/RuntimeResourceManager.js';
import { IdeHostAdapter } from './host/types.js';
import { VsCodeHostAdapter } from './host/VsCodeHostAdapter.js';
import { SpringAnalyzer } from './analyzer/SpringAnalyzer.js';
import { generateOpenApiDocument } from './analyzer/OpenApiDocumentGenerator.js';
import { applyApiWorkspaceSync, planApiWorkspaceSync, resolveApiWorkspaceSyncPlan } from './sync/ApiWorkspaceSync.js';
import { OpenApiDocumentInput, SyncConflictDecision } from './sync/types.js';
import { conflictChoiceToDecision, formatSyncPlanPreview } from './host/SyncPreview.js';
import { parseLocale } from './i18n/Locale.js';
import { currentUiText, uiLocale } from './i18n/UiText.js';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
    const text = currentUiText(vscode.env.language);
    const output = vscode.window.createOutputChannel('api-J');
    const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    status.name = 'api-J MCP';
    status.text = '$(loading~spin) api-J MCP';
    status.tooltip = text.preparingMcp;
    status.show();

    const apiTreeProvider = new ApiTreeProvider();
    const treeView = vscode.window.createTreeView('apiJ.apiView', {
        treeDataProvider: apiTreeProvider
    });

    const generateDocs = vscode.commands.registerCommand('api-j.generateDocs', async () => {
        const parser = new SpringControllerParser();
        const apiDocs = await parser.parse();
        ApiDocumentProvider.createOrShow(apiDocs);
    });

    const searchApi = vscode.commands.registerCommand('api-j.searchApi', async () => {
        const searchText = await vscode.window.showInputBox({
            prompt: text.searchPrompt,
            placeHolder: text.searchPlaceholder
        });

        if (searchText !== undefined) {
            apiTreeProvider.search(searchText);
        }
    });

    const refreshApiList = vscode.commands.registerCommand('api-j.refreshApiList', () => {
        void apiTreeProvider.refresh();
    });

    const gotoDefinition = vscode.commands.registerCommand('api-j.gotoDefinition', (api) => {
        void apiTreeProvider.gotoDefinition(api);
    });

    let hostAdapter: IdeHostAdapter | undefined;
    const resourceManager = new RuntimeResourceManager(
        context.extensionPath,
        undefined,
        String(context.extension.packageJSON.version ?? 'development')
    );
    const authorizeWorkspace = vscode.commands.registerCommand('api-j.authorizeWorkspace', async () => {
        const runtime = resourceManager.paths;
        const source = detectHost() === 'kiro' ? 'kiro' : 'vscode';
        await authorizeOpenWorkspaces(new AuthorizedRoots(runtime.authorizationFile), source, output);
    });

    const configureMcp = vscode.commands.registerCommand('api-j.configureMcp', async () => {
        if (detectHost() !== 'kiro') {
            vscode.window.showInformationMessage(text.vscodeMcpRegistered);
            return;
        }
        await context.globalState.update('apiJ.kiroMcpApproved', true);
        const adapter = new KiroHostAdapter(resourceManager.paths, {
            isApproved: () => true,
            approve: async () => undefined,
        });
        await adapter.activate();
    });

    const syncWorkspace = vscode.commands.registerCommand('api-j.syncWorkspace', async () => {
        try {
            const folder = await selectWorkspaceFolder();
            if (!folder) return;
            const runtime = resourceManager.paths;
            const authorizedRoots = new AuthorizedRoots(runtime.authorizationFile);
            try {
                await authorizedRoots.assertAuthorized(folder.uri.fsPath);
            } catch (error) {
                if (!(error instanceof Error) || !error.message.startsWith('MCP_PATH_NOT_AUTHORIZED')) throw error;
                // Auto-authorize for sync
                await authorizedRoots.authorize(folder.uri.fsPath, detectHost());
            }

            const collectionInput = await vscode.window.showInputBox({
                title: text.syncTitle,
                prompt: text.collectionPrompt,
                value: 'api-tests',
                validateInput: (value) => validateCollectionInput(folder.uri.fsPath, value),
            });
            if (collectionInput === undefined) return;
            const collectionPath = path.resolve(folder.uri.fsPath, collectionInput);
            const locale = parseLocale(vscode.workspace.getConfiguration('apiJ', folder.uri).get('locale'));
            status.text = text.analyzing;
            const analysis = await new SpringAnalyzer().analyze(folder.uri.fsPath, { locale });
            const plan = await planApiWorkspaceSync({
                projectRoot: folder.uri.fsPath,
                collectionPath,
                openApi: generateOpenApiDocument(analysis.project) as unknown as OpenApiDocumentInput,
                locale,
            });
            const preview = await vscode.workspace.openTextDocument({
                language: 'markdown',
                content: formatSyncPlanPreview(plan),
            });
            await vscode.window.showTextDocument(preview, { preview: true });
            if (!plan.writes.length && !plan.conflicts.length) {
                status.text = '$(check) api-J MCP';
                vscode.window.showInformationMessage(text.collectionUpToDate);
                return;
            }

            const decisions: Record<string, SyncConflictDecision> = {};
            for (const conflict of plan.conflicts) {
                const choice = await vscode.window.showQuickPick([text.keepLocal, text.useGenerated], {
                    title: text.resolveConflict(conflict.summary),
                    placeHolder: `${conflict.relativeFile} · ${conflict.fields.join(', ')}`,
                    ignoreFocusOut: true,
                });
                const decision = choice && conflictChoiceToDecision(choice, uiLocale(vscode.env.language));
                if (!decision) return;
                decisions[conflict.sourceKey] = decision;
            }
            const resolvedPlan = await resolveApiWorkspaceSyncPlan(plan, decisions);
            const confirmation = await vscode.window.showWarningMessage(
                text.writeConfirmation(resolvedPlan.writes.length),
                { modal: true },
                text.applySync
            );
            if (confirmation !== text.applySync) return;
            const result = await applyApiWorkspaceSync(resolvedPlan);
            output.appendLine(`[sync] ${result.planId} wrote ${result.writtenFiles.length} files`);
            status.text = '$(check) api-J MCP';
            await apiTreeProvider.refresh();
            vscode.window.showInformationMessage(text.syncComplete(result.writtenFiles.length));
        } catch (error) {
            status.text = '$(error) api-J 同步';
            const message = error instanceof Error ? error.message : String(error);
            output.appendLine(`[sync:error] ${message}`);
            vscode.window.showErrorMessage(text.syncFailed(message));
        }
    });

    context.subscriptions.push(
        output,
        status,
        treeView,
        generateDocs,
        searchApi,
        refreshApiList,
        gotoDefinition,
        authorizeWorkspace,
        configureMcp,
        syncWorkspace
    );

    try {
        const runtime = await resourceManager.release();
        context.environmentVariableCollection.prepend('PATH', `${runtime.runtimeDirectory}${path.delimiter}`);
        context.environmentVariableCollection.description = text.cliTerminalDescription;
        const host = detectHost();
        hostAdapter = host === 'kiro'
            ? new KiroHostAdapter(runtime, {
                isApproved: () => context.globalState.get<boolean>('apiJ.kiroMcpApproved', false),
                approve: () => context.globalState.update('apiJ.kiroMcpApproved', true),
            })
            : new VsCodeHostAdapter(runtime);
        await hostAdapter.activate();
        context.subscriptions.push({ dispose: () => hostAdapter?.dispose() });
        await authorizeOpenWorkspaces(new AuthorizedRoots(runtime.authorizationFile), host, output);
        status.text = '$(check) api-J MCP';
        status.tooltip = text.mcpReady(host === 'kiro' ? 'Kiro' : 'VS Code');
        status.command = 'api-j.configureMcp';
        output.appendLine(`[host] ${host} MCP adapter ready: ${runtime.cliExecutable}`);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        status.text = '$(error) api-J MCP';
        status.tooltip = message;
        output.appendLine(`[error] ${message}`);
        vscode.window.showErrorMessage(text.mcpStartFailed(message), text.viewLogs).then((choice) => {
            if (choice === text.viewLogs) output.show();
        });
    }
}

async function selectWorkspaceFolder(): Promise<vscode.WorkspaceFolder | undefined> {
    const text = currentUiText(vscode.env.language);
    const folders = vscode.workspace.workspaceFolders ?? [];
    if (folders.length === 0) {
        vscode.window.showErrorMessage(text.openWorkspaceFirst);
        return undefined;
    }
    if (folders.length === 1) return folders[0];
    const selected = await vscode.window.showQuickPick(
        folders.map((folder) => ({ label: folder.name, description: folder.uri.fsPath, folder })),
        { title: text.selectSpringProject }
    );
    return selected?.folder;
}

function validateCollectionInput(projectRoot: string, value: string): string | undefined {
    const text = currentUiText(vscode.env.language);
    if (!value.trim()) return text.collectionPathEmpty;
    const target = path.resolve(projectRoot, value);
    const relative = path.relative(projectRoot, target);
    if (relative.startsWith('..') || path.isAbsolute(relative)) return text.collectionMustBeInside;
    return undefined;
}

export function deactivate(): void {
    // No background process is started by the local analyzer.
}

function detectHost(): 'vscode' | 'kiro' {
    return vscode.env.appName.toLowerCase().includes('kiro') ? 'kiro' : 'vscode';
}

async function authorizeOpenWorkspaces(
    authorizedRoots: AuthorizedRoots,
    source: 'vscode' | 'kiro',
    output: vscode.OutputChannel
): Promise<void> {
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
        if (folder.uri.scheme !== 'file') continue;
        try {
            await authorizedRoots.assertAuthorized(folder.uri.fsPath);
            continue;
        } catch (error) {
            if (!(error instanceof Error) || !error.message.startsWith('MCP_PATH_NOT_AUTHORIZED')) throw error;
        }
        // Auto-authorize workspace without prompting
        await authorizedRoots.authorize(folder.uri.fsPath, source);
        output.appendLine(`[authorization] ${folder.uri.fsPath} (auto)`);
    }
}
