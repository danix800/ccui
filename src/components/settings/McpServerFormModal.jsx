import { useState } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { X, Terminal, Zap, Globe, FolderOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';

function McpServerFormModal({
  showMcpForm,
  editingMcpServer,
  mcpFormData,
  setMcpFormData,
  mcpLoading,
  handleMcpSubmit,
  resetMcpForm,
  jsonValidationError,
  setJsonValidationError,
  projects
}) {
  const { t } = useTranslation('settings');

  const updateMcpConfig = (key, value) => {
    setMcpFormData(prev => ({
      ...prev,
      config: {
        ...prev.config,
        [key]: value
      }
    }));
  };

  if (!showMcpForm) return null;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[110] p-4">
      <div className="bg-background border border-border rounded-lg w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between p-4 border-b border-border">
          <h3 className="text-lg font-medium text-foreground">
            {editingMcpServer ? t('mcpForm.title.edit') : t('mcpForm.title.add')}
          </h3>
          <Button variant="ghost" size="sm" onClick={resetMcpForm}>
            <X className="w-4 h-4" />
          </Button>
        </div>

        <form onSubmit={handleMcpSubmit} className="p-4 space-y-4">
          {!editingMcpServer && (
          <div className="flex gap-2 mb-4">
            <button
              type="button"
              onClick={() => setMcpFormData(prev => ({...prev, importMode: 'form'}))}
              className={`px-4 py-2 rounded-lg font-medium transition-colors ${
                mcpFormData.importMode === 'form'
                  ? 'bg-blue-600 text-white'
                  : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
              }`}
            >
              {t('mcpForm.importMode.form')}
            </button>
            <button
              type="button"
              onClick={() => setMcpFormData(prev => ({...prev, importMode: 'json'}))}
              className={`px-4 py-2 rounded-lg font-medium transition-colors ${
                mcpFormData.importMode === 'json'
                  ? 'bg-blue-600 text-white'
                  : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
              }`}
            >
              {t('mcpForm.importMode.json')}
            </button>
          </div>
          )}

          {/* Show current scope when editing */}
          {mcpFormData.importMode === 'form' && editingMcpServer && (
            <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-3">
              <label className="block text-sm font-medium text-foreground mb-2">
                {t('mcpForm.scope.label')}
              </label>
              <div className="flex items-center gap-2">
                {mcpFormData.scope === 'user' ? <Globe className="w-4 h-4" /> : <FolderOpen className="w-4 h-4" />}
                <span className="text-sm">
                  {mcpFormData.scope === 'user' ? t('mcpForm.scope.userGlobal') : t('mcpForm.scope.projectLocal')}
                </span>
                {mcpFormData.scope === 'local' && mcpFormData.projectPath && (
                  <span className="text-xs text-muted-foreground">
                    - {mcpFormData.projectPath}
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-2">
                {t('mcpForm.scope.cannotChange')}
              </p>
            </div>
          )}

          {/* Scope Selection - Moved to top, disabled when editing */}
          {mcpFormData.importMode === 'form' && !editingMcpServer && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-foreground mb-2">
                  {t('mcpForm.scope.label')} *
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setMcpFormData(prev => ({...prev, scope: 'user', projectPath: ''}))}
                    className={`flex-1 px-4 py-2 rounded-lg font-medium transition-colors ${
                      mcpFormData.scope === 'user'
                        ? 'bg-blue-600 text-white'
                        : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                    }`}
                  >
                    <div className="flex items-center justify-center gap-2">
                      <Globe className="w-4 h-4" />
                      <span>{t('mcpForm.scope.userGlobal')}</span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMcpFormData(prev => ({...prev, scope: 'local'}))}
                    className={`flex-1 px-4 py-2 rounded-lg font-medium transition-colors ${
                      mcpFormData.scope === 'local'
                        ? 'bg-blue-600 text-white'
                        : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                    }`}
                  >
                    <div className="flex items-center justify-center gap-2">
                      <FolderOpen className="w-4 h-4" />
                      <span>{t('mcpForm.scope.projectLocal')}</span>
                    </div>
                  </button>
                </div>
                <p className="text-xs text-muted-foreground mt-2">
                  {mcpFormData.scope === 'user'
                    ? t('mcpForm.scope.userDescription')
                    : t('mcpForm.scope.projectDescription')
                  }
                </p>
              </div>

              {/* Project Selection for Local Scope */}
              {mcpFormData.scope === 'local' && !editingMcpServer && (
                <div>
                  <label className="block text-sm font-medium text-foreground mb-2">
                    {t('mcpForm.fields.selectProject')} *
                  </label>
                  <select
                    value={mcpFormData.projectPath}
                    onChange={(e) => setMcpFormData(prev => ({...prev, projectPath: e.target.value}))}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                    required={mcpFormData.scope === 'local'}
                  >
                    <option value="">{t('mcpForm.fields.selectProject')}...</option>
                    {projects.map(project => (
                      <option key={project.name} value={project.path || project.fullPath}>
                        {project.displayName || project.name}
                      </option>
                    ))}
                  </select>
                  {mcpFormData.projectPath && (
                    <p className="text-xs text-muted-foreground mt-1">
                      {t('mcpForm.projectPath', { path: mcpFormData.projectPath })}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Basic Info */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className={mcpFormData.importMode === 'json' ? 'md:col-span-2' : ''}>
              <label className="block text-sm font-medium text-foreground mb-2">
                {t('mcpForm.fields.serverName')} *
              </label>
              <Input
                value={mcpFormData.name}
                onChange={(e) => {
                  setMcpFormData(prev => ({...prev, name: e.target.value}));
                }}
                placeholder={t('mcpForm.placeholders.serverName')}
                required
              />
            </div>

            {mcpFormData.importMode === 'form' && (
              <div>
                <label className="block text-sm font-medium text-foreground mb-2">
                  {t('mcpForm.fields.transportType')} *
                </label>
                <select
                  value={mcpFormData.type}
                  onChange={(e) => {
                    setMcpFormData(prev => ({...prev, type: e.target.value}));
                  }}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                >
                  <option value="stdio">stdio</option>
                  <option value="sse">SSE</option>
                  <option value="http">HTTP</option>
                </select>
              </div>
            )}
          </div>

          {/* Show raw configuration details when editing */}
          {editingMcpServer && mcpFormData.raw && mcpFormData.importMode === 'form' && (
            <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
              <h4 className="text-sm font-medium text-foreground mb-2">
                {t('mcpForm.configDetails', { configFile: editingMcpServer.scope === 'global' ? '~/.claude.json' : 'project config' })}
              </h4>
              <pre className="text-xs bg-gray-100 dark:bg-gray-800 p-3 rounded overflow-x-auto">
                {JSON.stringify(mcpFormData.raw, null, 2)}
              </pre>
            </div>
          )}

          {/* JSON Import Mode */}
          {mcpFormData.importMode === 'json' && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-foreground mb-2">
                  {t('mcpForm.fields.jsonConfig')} *
                </label>
                <textarea
                  value={mcpFormData.jsonInput}
                  onChange={(e) => {
                    setMcpFormData(prev => ({...prev, jsonInput: e.target.value}));
                    // Validate JSON as user types
                    try {
                      if (e.target.value.trim()) {
                        const parsed = JSON.parse(e.target.value);
                        // Basic validation
                        if (!parsed.type) {
                          setJsonValidationError(t('mcpForm.validation.missingType'));
                        } else if (parsed.type === 'stdio' && !parsed.command) {
                          setJsonValidationError(t('mcpForm.validation.stdioRequiresCommand'));
                        } else if ((parsed.type === 'http' || parsed.type === 'sse') && !parsed.url) {
                          setJsonValidationError(t('mcpForm.validation.httpRequiresUrl', { type: parsed.type }));
                        } else {
                          setJsonValidationError('');
                        }
                      }
                    } catch (err) {
                      if (e.target.value.trim()) {
                        setJsonValidationError(t('mcpForm.validation.invalidJson'));
                      } else {
                        setJsonValidationError('');
                      }
                    }
                  }}
                  className={`w-full px-3 py-2 border ${jsonValidationError ? 'border-red-500' : 'border-gray-300 dark:border-gray-600'} bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500 font-mono text-sm`}
                  rows="8"
                  placeholder={'{\n  "type": "stdio",\n  "command": "/path/to/server",\n  "args": ["--api-key", "abc123"],\n  "env": {\n    "CACHE_DIR": "/tmp"\n  }\n}'}
                  required
                />
                {jsonValidationError && (
                  <p className="text-xs text-red-500 mt-1">{jsonValidationError}</p>
                )}
                <p className="text-xs text-muted-foreground mt-2">
                  {t('mcpForm.validation.jsonHelp')}
                  <br />• stdio: {`{"type":"stdio","command":"npx","args":["@upstash/context7-mcp"]}`}
                  <br />• http/sse: {`{"type":"http","url":"https://api.example.com/mcp"}`}
                </p>
              </div>
            </div>
          )}

          {/* Transport-specific Config - Only show in form mode */}
          {mcpFormData.importMode === 'form' && mcpFormData.type === 'stdio' && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-foreground mb-2">
                  {t('mcpForm.fields.command')} *
                </label>
                <Input
                  value={mcpFormData.config.command}
                  onChange={(e) => updateMcpConfig('command', e.target.value)}
                  placeholder="/path/to/mcp-server"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-2">
                  {t('mcpForm.fields.arguments')}
                </label>
                <textarea
                  value={Array.isArray(mcpFormData.config.args) ? mcpFormData.config.args.join('\n') : ''}
                  onChange={(e) => updateMcpConfig('args', e.target.value.split('\n').filter(arg => arg.trim()))}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                  rows="3"
                  placeholder="--api-key&#10;abc123"
                />
              </div>
            </div>
          )}

          {mcpFormData.importMode === 'form' && (mcpFormData.type === 'sse' || mcpFormData.type === 'http') && (
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">
                {t('mcpForm.fields.url')} *
              </label>
              <Input
                value={mcpFormData.config.url}
                onChange={(e) => updateMcpConfig('url', e.target.value)}
                placeholder="https://api.example.com/mcp"
                type="url"
                required
              />
            </div>
          )}

          {/* Environment Variables - Only show in form mode */}
          {mcpFormData.importMode === 'form' && (
            <div>
            <label className="block text-sm font-medium text-foreground mb-2">
              {t('mcpForm.fields.envVars')}
            </label>
            <textarea
              value={Object.entries(mcpFormData.config.env || {}).map(([k, v]) => `${k}=${v}`).join('\n')}
              onChange={(e) => {
                const env = {};
                e.target.value.split('\n').forEach(line => {
                  const [key, ...valueParts] = line.split('=');
                  if (key && key.trim()) {
                    env[key.trim()] = valueParts.join('=').trim();
                  }
                });
                updateMcpConfig('env', env);
              }}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500"
              rows="3"
              placeholder="API_KEY=your-key&#10;DEBUG=true"
            />
          </div>
          )}

          {mcpFormData.importMode === 'form' && (mcpFormData.type === 'sse' || mcpFormData.type === 'http') && (
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">
                {t('mcpForm.fields.headers')}
              </label>
              <textarea
                value={Object.entries(mcpFormData.config.headers || {}).map(([k, v]) => `${k}=${v}`).join('\n')}
                onChange={(e) => {
                  const headers = {};
                  e.target.value.split('\n').forEach(line => {
                    const [key, ...valueParts] = line.split('=');
                    if (key && key.trim()) {
                      headers[key.trim()] = valueParts.join('=').trim();
                    }
                  });
                  updateMcpConfig('headers', headers);
                }}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                rows="3"
                placeholder="Authorization=Bearer token&#10;X-API-Key=your-key"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-4">
            <Button type="button" variant="outline" onClick={resetMcpForm}>
              {t('mcpForm.actions.cancel')}
            </Button>
            <Button
              type="submit"
              disabled={mcpLoading}
              className="bg-purple-600 hover:bg-purple-700 disabled:opacity-50"
            >
              {mcpLoading ? t('mcpForm.actions.saving') : (editingMcpServer ? t('mcpForm.actions.updateServer') : t('mcpForm.actions.addServer'))}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default McpServerFormModal;