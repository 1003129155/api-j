import * as vscode from 'vscode';
import { ApiEndpoint, ApiParameter } from '../types/index.js';
import { currentUiText } from '../i18n/UiText.js';

export class ApiDocumentProvider {
    private static panel: vscode.WebviewPanel | undefined;
    private static readonly text = currentUiText(vscode.env.language);

    static createOrShow(apiDocs: ApiEndpoint[]): void {
        if (this.panel) {
            this.panel.webview.html = this.getWebviewContent(apiDocs);
            this.panel.reveal();
            return;
        }

        this.panel = vscode.window.createWebviewPanel(
            'apiJ.apiDocs',
            this.text.apiDocsTitle,
            vscode.ViewColumn.One,
            { enableScripts: false }
        );
        this.panel.webview.html = this.getWebviewContent(apiDocs);
        this.panel.onDidDispose(() => {
            this.panel = undefined;
        });
    }

    private static getWebviewContent(apiDocs: ApiEndpoint[]): string {
        return `<!doctype html>
<html lang="${this.escapeHtml(vscode.env.language)}">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${this.escapeHtml(this.text.apiDocsTitle)}</title>
  <style>
    body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); }
    article { border-bottom: 1px solid var(--vscode-panel-border); padding: 12px 0; }
    code { font-family: var(--vscode-editor-font-family); }
  </style>
</head>
<body>
  <h1>${this.escapeHtml(this.text.apiDocsHeading)}</h1>
  ${apiDocs.map((endpoint) => this.renderEndpoint(endpoint)).join('')}
</body>
</html>`;
    }

    private static renderEndpoint(endpoint: ApiEndpoint): string {
        const description = endpoint.description
            ? `<p>${this.escapeHtml(endpoint.description)}</p>`
            : '';
        const parameters = endpoint.parameters.map((parameter) => this.renderParameter(parameter)).join('');

        return `<article>
  <h2><code>${this.escapeHtml(endpoint.method.toUpperCase())} ${this.escapeHtml(endpoint.path)}</code></h2>
  ${description}
  <h3>${this.escapeHtml(this.text.parameters)}</h3>
  <ul>${parameters || `<li>${this.escapeHtml(this.text.none)}</li>`}</ul>
  <h3>${this.escapeHtml(this.text.returnType)}</h3>
  <pre>${this.escapeHtml(endpoint.responseType ?? this.text.undeclared)}</pre>
</article>`;
    }

    private static renderParameter(parameter: ApiParameter): string {
        const requirement = parameter.required ? this.text.required : this.text.optional;
        const description = parameter.description ? ` — ${parameter.description}` : '';
        return `<li>${this.escapeHtml(parameter.name)} (${this.escapeHtml(parameter.type)}) — ${requirement}${this.escapeHtml(description)}</li>`;
    }

    private static escapeHtml(value: string): string {
        return value
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }
}
