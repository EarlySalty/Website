# dl-brand

```html
<link rel="stylesheet" href="/brand/tokens.css"><link rel="stylesheet" href="/brand/nav.css">
<script src="/brand/nav.js" defer></script>
```

Static asset package for tokens, fonts, the shared logo, floating navigation, footer, and the Google Preferred-Sources button. Labels in the navigation and the generated footer follow the page language: a `<html lang>` value starting with `en` gets English labels, other pages get German ones. English pages do not get the Preferred-Sources button. Disable the footer with:

```html
<script src="/brand/nav.js" defer data-footer="false"></script>
```
