<?php
/**
 * Plugin Name:       Trameforms
 * Description:       Embed the forms of your Trameforms instance with a block or a shortcode.
 * Version:           0.1.0
 * Requires at least: 6.5
 * Requires PHP:      7.4
 * Author:            H-Box
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       trameforms
 * Domain Path:       /languages
 *
 * @package Trameforms
 */

defined( 'ABSPATH' ) || exit;

define( 'TRAMEFORMS_VERSION', '0.1.0' );
define( 'TRAMEFORMS_FILE', __FILE__ );
define( 'TRAMEFORMS_OPTION', 'trameforms_instance_url' );

require_once __DIR__ . '/includes/validation.php';
require_once __DIR__ . '/includes/render.php';
require_once __DIR__ . '/includes/settings.php';

/**
 * Registers the resize script, the shortcode and the block.
 */
function trameforms_init() {
	// Bundled translations: needed as long as the plugin is not distributed through wordpress.org.
	// phpcs:ignore PluginCheck.CodeAnalysis.DiscouragedFunctions.load_plugin_textdomainFound
	load_plugin_textdomain( 'trameforms', false, dirname( plugin_basename( TRAMEFORMS_FILE ) ) . '/languages' );

	// Not deferred on purpose: the listener must exist before the frame announces its height.
	wp_register_script(
		'trameforms-embed',
		plugins_url( 'assets/embed.js', TRAMEFORMS_FILE ),
		array(),
		TRAMEFORMS_VERSION,
		array( 'in_footer' => false )
	);

	add_shortcode( 'trameforms', 'trameforms_shortcode' );

	register_block_type( __DIR__ . '/block', array( 'render_callback' => 'trameforms_render_block' ) );
	wp_set_script_translations( 'trameforms-form-editor-script', 'trameforms', __DIR__ . '/languages' );
}
add_action( 'init', 'trameforms_init' );
