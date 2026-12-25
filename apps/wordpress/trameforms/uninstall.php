<?php
/**
 * Removes the only stored setting. Forms and answers live on the Trameforms instance.
 *
 * @package Trameforms
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

if ( is_multisite() ) {
	$trameforms_sites = get_sites(
		array(
			'fields' => 'ids',
			'number' => 0,
		)
	);
	foreach ( $trameforms_sites as $trameforms_site ) {
		delete_blog_option( $trameforms_site, 'trameforms_instance_url' );
	}
} else {
	delete_option( 'trameforms_instance_url' );
}
