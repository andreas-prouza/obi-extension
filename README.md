# OBI: Object Builder for i

<p align="center">
  <img src="asserts/img/ext/logo.png" alt="OBI logo" width="96"><br>
  <a href="https://www.buymeacoffee.com/prouza"><img src="https://img.shields.io/badge/%F0%9F%8D%BA-Buy%20me%20a%20beer-red?style=flat" alt="Buy me a beer"></a>
</p>

**OBI** is a VS Code extension that builds IBM i objects from sources you keep **locally** (and in git).
It detects which sources changed, resolves everything that depends on them, generates the build commands in the correct order and runs them on your IBM i via SSH.
Joblogs, spool files and compile errors come back into VS Code.

Watch the intro (1:49):

[![OBI intro video: build IBM i from VS Code](asserts/img/ext/intro-video.jpg)](https://www.prouza.at/en/)

- [Features](#features)
- [How it works](#how-it-works)
- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Documentation](#documentation)
- [Related projects](#related-projects)


# Features

* **Build profiles**  
  Build only the current source or all changes.
  Switch between user profiles (e.g. different target libraries or users) with one click.

  <img src="asserts/img/ext/controller-1.png" alt="OBI build view" width="300">

* **Change detection**  
  OBI stores a hash of every successfully built source and only builds what changed since then.

* **Dependency-aware build order**  
  All objects depending on a changed source are rebuilt as well, in the correct order (e.g. tables before programs).
  See [Dependencies](asserts/docs/dependencies.md).

  ![Preview build](asserts/img/ext/show-changes.png)

* **Build summary**  
  See every object, its commands and status, and why it is in the list (changed, or which source it depends on).
  Exclude sources or single commands, add sources, edit a command before running it,
  and open the **joblog**, **spool file** and **error output** of each command.
  After a failure, **Continue build** runs only what is still open; **Rerun build** starts the same list from the beginning.

  ![Build summary](asserts/img/ext/build-summary.png)

* **Compile errors in the Problems view**  
  Compiler messages (`*EVENTF`) are shown directly in your source.

* **Build state in the Explorer and the editor**  
  Badges show which sources changed or failed in the last build.
  Above each source a CodeLens shows how many sources use it, what it depends on and when it was built last.

  ![CodeLens and Explorer badges](asserts/img/ext/codelens.png)

* **Dependency graph, check and detection**  
  See the dependencies of a source as a graph, check `dependency.json` for errors
  and detect missing copybook dependencies (`/COPY`, `/INCLUDE`, `EXEC SQL INCLUDE`) in RPG sources.

  ![Dependency graph](asserts/img/ext/dependency-graph.png)

* **Build history and statistics**  
  Every build is kept. Browse by date or by source and filter for specific sources.
  The build statistics show failures and the slowest sources and build phases; the Timeline view lists the builds of a source.

* **Build packages and branch builds**  
  Collect sources for a ticket in a build package and build them together.
  On a branch with a ticket number, builds go into the libraries of that ticket.
  With [i-Releaser](https://github.com/andreas-prouza/i-releaser), a build package can be deployed from VS Code.

* **Source filters**  
  Individual source trees with descriptions, a sortable/filterable table view and a quick search over names and descriptions.

  ![Source filters](asserts/img/ext/source-filter-1.png)

* **Per-source build settings**  
  Override settings (e.g. `ACTGRP`, `TARGET_LIB`) or the whole list of build steps for single sources.

* **Fully configurable build commands**  
  Commands per source type, with variables such as `$(TARGET_LIB)`, `$(OBJ_NAME)` or your own.

* **Git information** (branch and commit) is stored with each build.
  On GitHub, a workflow can comment the build preview on every pull request.

* **AI assistants** in VS Code can use OBI tools: dependencies, build preview, compile errors and build logs.

* UI available in **English** and **German**.


# How it works

You work with your sources **locally** on your PC and share them with your team via **git**.
The IFS is only used to compile.

![Concept](asserts/img/ext/concept.png)

1. **Preview build**: OBI compares the local sources with the last successful build and creates a build list (including all dependent objects).
2. **Run build**: the configuration and the sources to build are transferred to the IFS via SSH.
3. The [OBI backend](https://github.com/andreas-prouza/obi) on your IBM i runs the build commands.
4. Results (status, joblog, spool files, compile errors) are downloaded and shown in the build summary.


# Requirements

**On IBM i**
* SSH daemon running (`STRTCPSVR *SSHD`)
* Open source package manager (YUM) with `bash`
* Python 3.12 or higher
* The [OBI backend](https://github.com/andreas-prouza/obi) cloned into the IFS and set up (`setup.sh`)
* A home directory for your user profile (see the [SSH setup](asserts/docs/ssh.md))

**On your PC**
* VS Code 1.90 or higher
* SSH access to your IBM i (SSH key recommended, password also possible)
* Optional: git

A local Python installation is **not** required. The build list is generated by the extension itself.


# Quick start

1. Set up SSH and your user profile on IBM i: [SSH setup](asserts/docs/ssh.md)
2. Install the OBI backend on IBM i:
   ```sh
   git clone https://github.com/andreas-prouza/obi /path/to/obi
   cd /path/to/obi
   ./setup.sh
   ```
3. Open an (empty) project folder in VS Code, switch to the **Object Builder for i** view and click **Initialize**.
4. Fill in the mandatory settings (remote host, SSH user, remote OBI path, ...) and save.
5. Put your sources into `src/<library>/<source file>/<member>.<attribute>.<type>` (e.g. `src/mylib/qrpglesrc/hello.rpgle.pgm`).
6. Click **Preview** in the OBI Build view, then **Run build** in the build summary.

The detailed walkthrough is in [Getting started](asserts/docs/getting-started.md).


# Documentation

| Guide | Content |
|---|---|
| [Getting started](asserts/docs/getting-started.md) | IBM i setup, project initialization, minimum configuration, migrating existing sources |
| [SSH setup](asserts/docs/ssh.md) | SSH daemon, bash, home directory, key authentication |
| [Building](asserts/docs/building.md) | Preview build, build summary, run build, build packages, branch builds, i-Releaser, compile errors, build history and statistics |
| [Sources](asserts/docs/sources.md) | Folder layout, source filters, quick search, descriptions, build state in the Explorer and the editor |
| [Dependencies](asserts/docs/dependencies.md) | Defining, checking and detecting dependencies, dependency graph, how they affect the build order |
| [Configuration](asserts/docs/configuration.md) | All config files, settings, profiles, build commands, variables, per-source settings |
| [AI assistants](asserts/docs/ai-assistants.md) | OBI tools for AI assistants in VS Code: dependencies, build preview, compile errors, build history and logs |

Want to work on OBI itself? See [CONTRIBUTING.md](CONTRIBUTING.md).


# Related projects

* [OBI](https://github.com/andreas-prouza/obi): the build backend running on IBM i
* [ibm-i-build-obi](https://github.com/andreas-prouza/ibm-i-build-obi): using OBI without VS Code (RDi, other IDEs) and further examples
* [cpysrc2ifs](https://github.com/andreas-prouza/ibm-i-build-obi/blob/main/src/prouzalib/qrpglesrc/cpysrc2ifs.sqlrpgle.pgm): RPG program to copy source members into the IFS

**Happy building!**
