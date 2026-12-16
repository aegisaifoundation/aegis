# AEGIS 1.0.0 beginner's guide

Connect two computers, send a message, and try a small learning exercise.
Each computer running AEGIS is called a **node**. We'll call yours A and the other one B.

## 1. Install AEGIS on both computers

1. Use two Windows x64 computers on the same private Wi-Fi or wired network.
2. Run the same `AEGIS-1.0.0-win-x64.exe` on each computer. Allow setup to finish.
3. Open **PowerShell** from the Start menu and run `aegis --version`.
4. Check that both computers show `1.0.0`.

The installer includes Node.js and Python. This exercise works without internet access.

## 2. Find each other

On both computers, run these commands one at a time in PowerShell.

```powershell
aegis runtime start
aegis runtime find node
```

If Windows asks about network access, allow it only on private networks.
Look for **Your node ID** and **Nearby**. Each ID starts with `lan-`.
Keep this window open for approval requests. Open a second PowerShell window for other commands.

## 3. Connect and send a message

On A, compare the nearby ID with B's **Your node ID**.
In the commands below, replace `B_ID` with B's full ID, including `lan-`.

1. On A, run `aegis connect B_ID`. Only A needs to send a request.
2. On B, check A's ID in the first window. Type `yes` or `no` and press Enter within 60 seconds.
3. After approval, run `aegis peers` on A. B should appear as **connected**.
4. On A, run `aegis node send-message B_ID "Hello from A"`. Check B's first window for the message.

To check whether B's memory engine is running, use `aegis engine ping B_ID aegis-memory`.
B can approve this check without sharing memory contents.
Read each prompt carefully. Decline requests you don't recognize.

## 4. Optional learning exercise

This exercise trains a small model that predicts what comes next in text.
It replaces the current local training model on each computer.

On A, run `'ababab' | Set-Content -Encoding ASCII "$env:TEMP\aegis-demo.txt"`.
On B, run `'acac' | Set-Content -Encoding ASCII "$env:TEMP\aegis-demo.txt"`.
Then run these commands on both computers.

```powershell
aegis train start --file "$env:TEMP\aegis-demo.txt"
aegis train predict a
```

A should predict `b` and B should predict `c`.
To combine the models, run `aegis FL initiate B_ID` on A. B can approve in its first window.
Run `aegis train predict a --federated` on both computers. Both should now show `b` and `c`.

Use sample text first. Shared model counts can reveal patterns in private text.
Running `aegis train start` without a file uses your agent conversation history.

## 5. Finish

On A, run `aegis disconnect B_ID`.
On both computers, press **Ctrl+C** in the discovery window, then run `aegis runtime stop`.

## If something goes wrong

- **Command not found** — Close PowerShell and open it again after installation.
- **No nearby nodes** — Check that both discovery windows are open and both computers use the same private network. Guest Wi-Fi may block connections.
- **No runtime attached** — Run `aegis runtime status`. If inactive, run `aegis runtime start`, then check `aegis runtime communication`.
