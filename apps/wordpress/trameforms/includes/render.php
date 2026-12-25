<?php
/**
 * Public output: the frame of a form, shared by the block and the shortcode.
 *
 * @package Trameforms
 */

defined( 'ABSPATH' ) || exit;

/**
 * Shortcode: [trameforms slug="contact" title="Contact us" height="600"].
 *
 * @param array|string $atts Shortcode attributes.
 * @return string
 */
function trameforms_shortcode( $atts ) {
	$atts = shortcode_atts(
		array(
			'slug'   => '',
			'title'  => '',
			'height' => 600,
		),
		$atts,
		'trameforms'
	);
	return trameforms_render_form( $atts, 'class="trameforms-form"' );
}

/**
 * Block rendering.
 *
 * @param array $attributes Block attributes.
 * @return string
 */
function trameforms_render_block( $attributes ) {
	return trameforms_render_form( $attributes, get_block_wrapper_attributes() );
}

/**
 * Builds the frame. Its only data are public: instance address, form identifier, title, height.
 *
 * @param array  $args               Keys: slug, title, height.
 * @param string $wrapper_attributes Escaped attributes of the wrapper element.
 * @return string
 */
function trameforms_render_form( $args, $wrapper_attributes ) {
	$slug = isset( $args['slug'] ) && is_string( $args['slug'] ) ? trim( $args['slug'] ) : '';
	if ( ! trameforms_is_valid_slug( $slug ) ) {
		return trameforms_editor_notice( __( 'Trameforms: the form identifier is missing or invalid. It is the last part of the form address (for example "contact").', 'trameforms' ) );
	}

	// Validated again on output: the option may have been written outside the settings page.
	$instance = trameforms_normalize_instance_url( get_option( TRAMEFORMS_OPTION, '' ) );
	if ( '' === $instance ) {
		return trameforms_editor_notice( __( 'Trameforms: enter the address of your instance in Settings → Trameforms.', 'trameforms' ) );
	}

	$title = isset( $args['title'] ) && is_string( $args['title'] ) ? trim( $args['title'] ) : '';
	if ( '' === $title ) {
		$title = __( 'Online form', 'trameforms' );
	}

	// Feed readers drop frames: link to the hosted page instead.
	if ( is_feed() ) {
		return sprintf( '<p><a href="%s">%s</a></p>', esc_url( $instance . '/f/' . $slug ), esc_html( $title ) );
	}

	// color-scheme: without it, the form follows the dark mode of the visitor and shows a dark frame
	// in a light page.
	$frame = sprintf(
		'<iframe class="trameforms-iframe" src="%s" title="%s" style="width:100%%;max-width:100%%;height:%dpx;border:0;display:block;color-scheme:light"></iframe>',
		esc_url( $instance . '/embed/' . $slug ),
		esc_attr( $title ),
		trameforms_frame_height( isset( $args['height'] ) ? $args['height'] : 0 )
	);

	return '<div ' . $wrapper_attributes . '>' . trameforms_resize_script() . $frame . '</div>';
}

/**
 * Loads the resize script, only on pages that display a form.
 *
 * The frame announces its height once at load, then only when it changes: the listener has to be in
 * place before the frame. Before the end of wp_head the script is queued (block themes render their
 * content first); afterwards its tag is returned to be printed right before the frame, because the
 * footer could come too late.
 *
 * @return string Script tag, or an empty string.
 */
function trameforms_resize_script() {
	wp_enqueue_script( 'trameforms-embed' );
	if ( ! did_action( 'wp_head' ) || doing_action( 'wp_head' ) ) {
		return '';
	}
	ob_start();
	wp_print_scripts( 'trameforms-embed' );
	return trim( (string) ob_get_clean() );
}

/**
 * Configuration problem: explained to the people who can fix it, invisible to visitors.
 *
 * @param string $message Message.
 * @return string
 */
function trameforms_editor_notice( $message ) {
	return current_user_can( 'edit_posts' ) ? '<p class="trameforms-notice">' . esc_html( $message ) . '</p>' : '';
}
