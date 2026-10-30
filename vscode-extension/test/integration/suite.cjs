// Runs inside the VS Code extension host. See run.mjs.
const vscode = require('vscode')
const fs = require('node:fs')
const path = require('node:path')

exports.run = async function run() {
  const failures = []
  const check = (name, condition, detail) => {
    console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}`)
    if (!condition) {
      failures.push(name)
      if (detail !== undefined) console.log(`      ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1500)}`)
    }
  }

  const extension = vscode.extensions.getExtension('robolancers.frc-mentor')
  const { view, runTool } = await extension.activate()
  const root = vscode.workspace.workspaceFolders[0].uri.fsPath
  const tool = (name, input) => runTool({ id: name, name, input })

  // ---- Tools, on a real workspace ----
  const read = await tool('read_file', { path: 'src/main/java/frc/robot/Robot.java' })
  check('read_file returns numbered lines', !read.isError && read.content.includes('1\tpackage frc.robot;'), read)
  const range = await tool('read_file', { path: 'src/main/java/frc/robot/Robot.java', start_line: 4, end_line: 4 })
  check('read_file reads a line range', range.content.startsWith('4\t  void teleopPeriodic() { motor.set(1); }\n\n(Showing lines 4-4 of 5.'), range)
  check('read_file refuses paths outside the project', (await tool('read_file', { path: '../outside.txt' })).isError)
  const secret = await tool('read_file', { path: '.env' })
  check('read_file refuses secrets files', secret.isError && !secret.content.includes('do-not-read'), secret)
  const found = await tool('find_files', { pattern: '**/*.java' })
  check('find_files finds the robot code', found.content.includes('src/main/java/frc/robot/Robot.java'), found)
  const searched = await tool('search_code', { pattern: 'motor\\.set' })
  check('search_code finds matching lines', searched.content.includes('src/main/java/frc/robot/Robot.java:4:'), searched)
  const diagnostics = await tool('get_diagnostics', {})
  check('get_diagnostics answers', !diagnostics.isError, diagnostics)
  const saved = await tool('write_sandbox_file', { file_name: 'pid-demo.html', content: '<p>PID</p>' })
  check('write_sandbox_file saves into ai-sandbox', !saved.isError && fs.readFileSync(path.join(root, 'ai-sandbox', 'pid-demo.html'), 'utf8') === '<p>PID</p>', saved)
  check('the sandbox ignores itself in git', fs.readFileSync(path.join(root, 'ai-sandbox', '.gitignore'), 'utf8').trim() === '*')
  check('write_sandbox_file refuses robot code', (await tool('write_sandbox_file', { file_name: 'Robot.java', content: 'x' })).isError)
  check('write_sandbox_file refuses other folders', (await tool('write_sandbox_file', { file_name: '../x.html', content: 'x' })).isError)

  // ---- Sign-in and a full turn against the test server ----
  const posted = []
  view.post = message => posted.push(message)

  await view.refresh()
  check('without a saved sign-in, the panel asks to sign in', posted.some(m => m.type === 'state' && m.phase === 'signed-out'))
  await view.signIn()
  const state = posted.filter(m => m.type === 'state').at(-1)
  check('signing in reaches the chat', state?.phase === 'ready' || state?.phase === 'disclosure', state)
  if (state?.phase === 'disclosure') {
    await view.acceptDisclosure()
  }
  await view.newConversation()

  const document = await vscode.workspace.openTextDocument(path.join(root, 'src', 'main', 'java', 'frc', 'robot', 'Robot.java'))
  const editor = await vscode.window.showTextDocument(document)
  editor.selection = new vscode.Selection(2, 0, 4, 0)

  posted.length = 0
  await view.send('/review src/main/java/frc/robot/Robot.java')
  const user = posted.find(m => m.type === 'user')
  const statuses = posted.filter(m => m.type === 'status').map(m => m.text)
  const html = posted.filter(m => m.type === 'segment').map(m => m.html).join('\n')
  const problems = posted.filter(m => m.type === 'notice')
  check('the message goes with the selected lines', user?.contextLabel === 'Robot.java · lines 3-4', user)
  check('the panel shows what the mentor is doing', statuses.includes('Loading the season reference') && statuses.includes('Reading src/main/java/frc/robot/Robot.java'), statuses)
  check('the reply streams in, rendered as Markdown', html.includes('Let me look at your code first.') && html.includes('<code>src/main/java/frc/robot/Robot.java:3</code>') && html.includes('<strong>Next:</strong>'), html)
  check('raw HTML in a reply is not rendered', !/<script/i.test(html))
  check('the turn ends without errors', posted.at(-2)?.type === 'done' && problems.length === 0, problems)

  // The next message continues the same conversation.
  posted.length = 0
  await view.send('thanks!')
  check('a second message gets a reply in the same conversation', posted.some(m => m.type === 'segment'), posted)

  await view.signOut()
  check('signing out returns to the sign-in screen', posted.some(m => m.type === 'state' && m.phase === 'signed-out'))

  // The panel's buttons come from the plugin's hooks/shared.ts.
  const panel = { webview: { options: {}, html: '', cspSource: 'vscode-webview:', asWebviewUri: uri => uri, onDidReceiveMessage: () => ({ dispose() {} }), postMessage: async () => true } }
  view.resolveWebviewView(panel)
  const attribute = /data-buttons="([^"]*)"/.exec(panel.webview.html)?.[1] ?? '[]'
  const buttons = JSON.parse(attribute.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'))
  check('the panel shows the plugin buttons, with short commands',
    JSON.stringify(buttons.map(b => b.command)) === JSON.stringify(['/review', '/tour', '/style-check', '/suggest-features', '/brainstorm', '/mentor-feedback']) &&
      buttons.every(b => b.label && b.description), buttons)

  if (failures.length) {
    throw new Error(`${failures.length} integration checks failed: ${failures.join('; ')}`)
  }
  console.log('All integration checks passed.')
}
