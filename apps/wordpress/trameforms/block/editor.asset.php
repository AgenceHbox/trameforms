<?php
/**
 * Dependencies of editor.js (written by hand: the plugin has no build step).
 *
 * @package Trameforms
 */

defined( 'ABSPATH' ) || exit;

return array(
	'dependencies' => array( 'wp-blocks', 'wp-block-editor', 'wp-components', 'wp-element', 'wp-i18n', 'wp-server-side-render' ),
	'version'      => '0.1.0',
);
