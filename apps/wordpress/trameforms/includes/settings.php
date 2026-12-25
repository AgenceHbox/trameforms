<?php
/**
 * Settings → Trameforms: one setting, the public address of the instance.
 *
 * @package Trameforms
 */

defined( 'ABSPATH' ) || exit;

/**
 * Declares the setting and its field.
 */
function trameforms_register_settings() {
	register_setting(
		'trameforms',
		TRAMEFORMS_OPTION,
		array(
			'type'              => 'string',
			'default'           => '',
			'sanitize_callback' => 'trameforms_sanitize_instance_url',
			'show_in_rest'      => false,
		)
	);
	add_settings_section( 'trameforms_main', '', '__return_null', 'trameforms' );
	add_settings_field(
		TRAMEFORMS_OPTION,
		__( 'Instance address', 'trameforms' ),
		'trameforms_instance_url_field',
		'trameforms',
		'trameforms_main',
		array( 'label_for' => TRAMEFORMS_OPTION )
	);
}
add_action( 'admin_init', 'trameforms_register_settings' );

/**
 * Validates the submitted address. A refused address keeps the previous one.
 *
 * @param mixed $value Submitted value.
 * @return string
 */
function trameforms_sanitize_instance_url( $value ) {
	if ( ! is_string( $value ) || '' === trim( $value ) ) {
		return '';
	}
	$url = trameforms_normalize_instance_url( $value );
	if ( '' !== $url ) {
		return $url;
	}
	add_settings_error(
		TRAMEFORMS_OPTION,
		'trameforms_invalid_url',
		__( 'Address refused: enter an address starting with https://, for example https://forms.example.com. The previous address was kept.', 'trameforms' )
	);
	return trameforms_normalize_instance_url( get_option( TRAMEFORMS_OPTION, '' ) );
}

/**
 * Address field.
 */
function trameforms_instance_url_field() {
	printf(
		'<input type="url" class="regular-text code" id="%1$s" name="%1$s" value="%2$s" placeholder="https://forms.example.com" aria-describedby="trameforms-url-help">',
		esc_attr( TRAMEFORMS_OPTION ),
		esc_attr( get_option( TRAMEFORMS_OPTION, '' ) )
	);
	printf(
		'<p class="description" id="trameforms-url-help">%s</p>',
		esc_html__( 'Public address of your Trameforms instance. No key or password is needed: this address is visible in the pages that display a form.', 'trameforms' )
	);
}

/**
 * Adds the page to the Settings menu.
 */
function trameforms_add_settings_page() {
	add_options_page( 'Trameforms', 'Trameforms', 'manage_options', 'trameforms', 'trameforms_settings_page' );
}
add_action( 'admin_menu', 'trameforms_add_settings_page' );

/**
 * Settings page.
 */
function trameforms_settings_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	?>
	<div class="wrap">
		<h1><?php echo esc_html( get_admin_page_title() ); ?></h1>
		<form action="options.php" method="post">
			<?php
			settings_fields( 'trameforms' );
			do_settings_sections( 'trameforms' );
			submit_button();
			?>
		</form>
		<h2><?php esc_html_e( 'Display a form', 'trameforms' ); ?></h2>
		<p><?php esc_html_e( 'Add the "Trameforms form" block to a page, or paste this shortcode with the identifier of a published form:', 'trameforms' ); ?></p>
		<p><code>[trameforms slug="contact" title="Contact"]</code></p>
	</div>
	<?php
}

/**
 * Link to the settings in the plugin list.
 *
 * @param string[] $links Existing links.
 * @return string[]
 */
function trameforms_action_links( $links ) {
	$url = admin_url( 'options-general.php?page=trameforms' );
	array_unshift( $links, sprintf( '<a href="%s">%s</a>', esc_url( $url ), esc_html__( 'Settings', 'trameforms' ) ) );
	return $links;
}
add_filter( 'plugin_action_links_' . plugin_basename( TRAMEFORMS_FILE ), 'trameforms_action_links' );
