"""publish.py - export the latest Data/*.csv to site/data/*.json inside the local clone
of cocoa-daily-dashboard, then commit and push if anything changed.

This is the one extra step appended to the existing "Cocoa research - daily data update"
scheduled task, run right after run_pipeline.py finishes rebuilding the workbook.

Usage:
    python publish.py <data_dir> <repo_dir>
"""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def run(cmd, cwd):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    print(" ".join(cmd), "->", r.returncode)
    if r.stdout.strip():
        print(r.stdout.strip())
    if r.returncode and r.stderr.strip():
        print(r.stderr.strip())
    return r


def main():
    if len(sys.argv) != 3:
        sys.exit("usage: publish.py <data_dir> <repo_dir>")
    data_dir, repo_dir = sys.argv[1], sys.argv[2]

    r = run([sys.executable, os.path.join(HERE, "export_site_data.py"), data_dir, repo_dir], cwd=repo_dir)
    if r.returncode:
        sys.exit("export_site_data.py failed - not publishing")

    run(["git", "add", "site/data"], cwd=repo_dir)
    diff = run(["git", "diff", "--cached", "--quiet"], cwd=repo_dir)
    if diff.returncode == 0:
        print("publish: no data changes, nothing to push")
        return
    run(["git", "commit", "-m", "Daily data update"], cwd=repo_dir)
    push = run(["git", "push"], cwd=repo_dir)
    if push.returncode:
        sys.exit("git push failed")
    print("publish: pushed updated site data")


if __name__ == "__main__":
    main()
