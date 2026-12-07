# H5P in WordPress

Play a `.h5p` file from the Media Library with a shortcode: no H5P plugin, no H5P server, and
nothing extracted on upload.

A plugin of one PHP file, beside the player's files:

```bash
npm install @missing-elements/h5p-offline-player @missing-elements/h5p-runtime
mkdir h5p-player-shortcode
cp -r node_modules/@missing-elements/h5p-offline-player/dist h5p-player-shortcode/h5p-player
cp -r node_modules/@missing-elements/h5p-runtime/dist h5p-player-shortcode/h5p-player/frame-assets
```

```php
<?php
// h5p-player-shortcode/h5p-player-shortcode.php
/**
 * Plugin Name: H5P Player Shortcode
 * Description: [h5p src="…"] plays a .h5p file with h5p-offline-player, with no H5P server.
 */

add_filter('upload_mimes', function ($types) {
    $types['h5p'] = 'application/zip';
    return $types;
});

add_shortcode('h5p', function ($atts) {
    $atts = shortcode_atts(['src' => ''], $atts, 'h5p');
    wp_enqueue_script_module('h5p-player', plugins_url('h5p-player/h5p-player.js', __FILE__));
    return '<h5p-player src="' . esc_url($atts['src']) . '"></h5p-player>';
});
```

Copy the folder to `wp-content/plugins/` and activate it. The filter lets the Media Library take
`.h5p` files; a post then plays one by its address:

```text
[h5p src="/wp-content/uploads/2026/12/course.h5p"]
```

The element finds its Service Worker and the runtime beside its script, so it needs no other
attribute. Packages play as data, none of their own code running on your site, whoever uploaded
them: keep it that way on a site with signed-in users, and never add `trusted` here
([Packages you did not make](../untrusted.md)). To upgrade, delete the plugin's `h5p-player`
folder and copy the two `dist/` folders again: `cp -r` into a folder that exists puts the copy
inside it.
`wp_enqueue_script_module` needs WordPress 6.5 or later.

Checked with WordPress 7.1 on PHP 8.3 in WordPress Playground, uploading through the Media
Library's own code and playing on the default theme.
