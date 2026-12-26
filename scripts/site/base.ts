/** `/`, or `/folder/` for a copy that lives in a folder: `BASE_PATH=folder npm run build`. Slashes around it are fine too. */
const folder = (process.env.BASE_PATH ?? '').replace(/^\/+|\/+$/g, '');
if (folder.includes(':')) {
  throw new Error('Git Bash turned BASE_PATH into a Windows path. Leave out the first slash: BASE_PATH=folder');
}

export const base = folder ? `/${folder}/` : '/';
