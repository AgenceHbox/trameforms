<?php
/**
 * Validation of the two values that build the frame address: instance URL and form identifier.
 *
 * @package Trameforms
 */

defined( 'ABSPATH' ) || exit;

/**
 * Reduces an address to the origin of the instance (scheme, host, port).
 *
 * A pasted page address (`https://forms.example.com/admin`) is accepted and reduced. Plain HTTP is
 * only accepted for a local instance.
 *
 * @param mixed $value Address typed by the administrator.
 * @return string Origin without trailing slash, or an empty string when the address is refused.
 */
function trameforms_normalize_instance_url( $value ) {
	if ( ! is_string( $value ) ) {
		return '';
	}
	$parts = wp_parse_url( trim( $value ) );
	if ( ! is_array( $parts ) || empty( $parts['scheme'] ) || empty( $parts['host'] ) ) {
		return '';
	}
	if ( isset( $parts['user'] ) || isset( $parts['pass'] ) ) {
		return '';
	}

	$scheme = strtolower( $parts['scheme'] );
	$host   = strtolower( $parts['host'] );
	if ( ! preg_match( '/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/D', $host ) ) {
		return '';
	}
	$is_local = in_array( $host, array( 'localhost', '127.0.0.1' ), true );
	if ( 'https' !== $scheme && ! ( 'http' === $scheme && $is_local ) ) {
		return '';
	}

	$port = isset( $parts['port'] ) ? ':' . (int) $parts['port'] : '';
	return $scheme . '://' . $host . $port;
}

/**
 * Checks a form identifier: same rule as the server (src/lib/form-slug.ts).
 *
 * @param mixed $slug Form identifier.
 * @return bool
 */
function trameforms_is_valid_slug( $slug ) {
	return is_string( $slug ) && 1 === preg_match( '/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $slug );
}

/**
 * Keeps the initial frame height within reasonable bounds.
 *
 * @param mixed $height Height in pixels.
 * @return int
 */
function trameforms_frame_height( $height ) {
	$height = is_numeric( $height ) ? (int) $height : 0;
	return $height > 0 ? min( max( $height, 100 ), 5000 ) : 600;
}
