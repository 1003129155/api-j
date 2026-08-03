import * as vscode from 'vscode';
import { ApiEndpoint } from '../types/index.js';
import { SpringControllerParser } from '../parser/SpringControllerParser.js';
import { currentUiText } from '../i18n/UiText.js';

export class ApiTreeProvider implements vscode.TreeDataProvider<ApiTreeItem> {
    private readonly text = currentUiText(vscode.env.language);
    private readonly changeEmitter = new vscode.EventEmitter<ApiTreeItem | undefined | null | void>();
    readonly onDidChangeTreeData = this.changeEmitter.event;

    private apiDocs: ApiEndpoint[] = [];
    private searchText = '';

    constructor() {
        void this.refresh();
    }

    getTreeItem(element: ApiTreeItem): vscode.TreeItem {
        return element;
    }

    getChildren(element?: ApiTreeItem): Thenable<ApiTreeItem[]> {
        if (!element) {
            const apis = this.filteredApis();
            const groups = [...new Set(apis.map((api) => api.group))];

            return Promise.resolve(groups.map((group) => new ApiTreeItem(
                group || this.text.ungrouped,
                group,
                vscode.TreeItemCollapsibleState.Expanded,
                'apiGroup',
                undefined,
                apis.filter((api) => api.group === group).length
            )));
        }

        if (element.contextValue === 'apiGroup') {
            return Promise.resolve(this.filteredApis()
                .filter((api) => api.group === element.id)
                .map((api) => new ApiTreeItem(
                    `${api.method.toUpperCase()} ${api.description || api.path}`,
                    api.id,
                    vscode.TreeItemCollapsibleState.None,
                    'apiEndpoint',
                    api.path
                )));
        }

        return Promise.resolve([]);
    }

    async refresh(): Promise<void> {
        const parser = new SpringControllerParser();
        this.apiDocs = await parser.parse();
        this.changeEmitter.fire();
    }

    search(text: string): void {
        this.searchText = text.trim().toLowerCase();
        this.changeEmitter.fire();
    }

    async gotoDefinition(apiItem: ApiTreeItem): Promise<void> {
        const api = this.apiDocs.find((candidate) => candidate.id === apiItem.id);
        if (!api?.location.filePath) {
            vscode.window.showErrorMessage(this.text.sourceNotFound);
            return;
        }

        try {
            const document = await vscode.workspace.openTextDocument(api.location.filePath);
            const position = new vscode.Position(
                Math.max(0, api.location.line - 1),
                Math.max(0, api.location.character)
            );
            const editor = await vscode.window.showTextDocument(document);
            editor.selection = new vscode.Selection(position, position);
            editor.revealRange(editor.selection, vscode.TextEditorRevealType.InCenter);
        } catch (error) {
            vscode.window.showErrorMessage(this.text.openSourceFailed(String(error)));
        }
    }

    private filteredApis(): ApiEndpoint[] {
        if (!this.searchText) {
            return this.apiDocs;
        }

        return this.apiDocs.filter((api) => [
            api.path,
            api.method,
            api.description ?? '',
            api.group
        ].some((value) => value.toLowerCase().includes(this.searchText)));
    }
}

class ApiTreeItem extends vscode.TreeItem {
    constructor(
        public readonly label: string,
        public readonly id: string,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState,
        public readonly contextValue: string,
        description?: string,
        childCount?: number
    ) {
        super(label, collapsibleState);
        this.tooltip = description || label;
        this.description = description || (childCount === undefined ? '' : `(${childCount})`);
        this.iconPath = contextValue === 'apiGroup'
            ? new vscode.ThemeIcon('folder')
            : new vscode.ThemeIcon('symbol-method');
    }
}
